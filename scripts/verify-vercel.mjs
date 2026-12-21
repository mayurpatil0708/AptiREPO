import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, out)
    } else if (entry.isFile()) {
      out.push(full)
    }
  }
  return out
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Vercel verification FAILED: ${msg}`)
  }
}

const root = process.cwd()
const distDir = resolve(root, 'dist')
const publicDataDir = resolve(root, 'public', 'data')
const vercelConfigPath = resolve(root, 'vercel.json')

// 1. Static output checks: dist/index.html exists and NO protected question JSON exists in dist/
const distIndexPath = join(distDir, 'index.html')
assert(existsSync(distIndexPath), 'dist/index.html is missing. Run build + prepare-vercel first.')
assert(!existsSync(join(distDir, 'data')), 'dist/data must be removed by scripts/prepare-vercel.mjs so static CDN cannot bypass /api/data.')

const distJsonFiles = walkFiles(distDir).filter(f => f.toLowerCase().endsWith('.json'))
assert(
  distJsonFiles.length === 0,
  `Unexpected JSON file(s) in static dist/ output: ${distJsonFiles.map(f => f.slice(distDir.length)).join(', ')}`,
)

// 2. Serverless function payload checks: public/data has manifest.json and every referenced question file
const manifestPath = join(publicDataDir, 'manifest.json')
assert(existsSync(manifestPath), 'public/data/manifest.json is missing.')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
assert(manifest && manifest.schema === 1 && typeof manifest.version === 'string' && Array.isArray(manifest.topics), 'public/data/manifest.json has invalid structure.')

let checkedFiles = 0
for (const topic of manifest.topics) {
  for (const file of topic.files) {
    const diskPath = join(publicDataDir, manifest.version, topic.section, topic.folder, `${file.difficulty}.json`)
    assert(existsSync(diskPath) && statSync(diskPath).isFile(), `Missing question file for serverless bundle: ${diskPath}`)
    const raw = readFileSync(diskPath)
    const digest = createHash('sha256').update(raw).digest('hex')
    assert(digest === file.sha256, `SHA-256 mismatch on ${diskPath}`)
    checkedFiles += 1
  }
}

// 3. vercel.json contract checks
assert(existsSync(vercelConfigPath), 'vercel.json is missing.')
const vercelCfg = JSON.parse(readFileSync(vercelConfigPath, 'utf8'))
assert(vercelCfg.framework === 'vite', 'vercel.json framework must be "vite".')
assert(vercelCfg.installCommand === 'npm ci', 'vercel.json installCommand must be "npm ci".')
assert(
  vercelCfg.buildCommand === 'npm run build && node scripts/prepare-vercel.mjs',
  'vercel.json buildCommand must run npm run build && node scripts/prepare-vercel.mjs.',
)
assert(vercelCfg.outputDirectory === 'dist', 'vercel.json outputDirectory must be "dist".')
assert(
  vercelCfg.functions?.['api/data.ts']?.includeFiles === 'public/data/**',
  'vercel.json must include public/data/** for api/data.ts.',
)
const dataRewrite = (vercelCfg.rewrites ?? []).find(
  r => r.source === '/data/:path*' && r.destination === '/api/data?path=:path*',
)
assert(Boolean(dataRewrite), 'vercel.json must rewrite /data/:path* to /api/data?path=:path*.')

// 4. Security headers and CSP inline-script hash verification
const globalRule = (vercelCfg.headers ?? []).find(h => h.source === '/(.*)')
assert(Boolean(globalRule), 'vercel.json must define global security headers for "/(.*)".')
const globalHeaders = new Map((globalRule.headers ?? []).map(h => [h.key.toLowerCase(), h.value]))

for (const required of [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
]) {
  assert(globalHeaders.has(required), `Missing required global header: ${required}`)
}

const csp = globalHeaders.get('content-security-policy')
assert(csp.includes("frame-ancestors 'none'"), 'CSP must include frame-ancestors \'none\'.')
assert(csp.includes("object-src 'none'"), 'CSP must include object-src \'none\'.')
assert(!/script-src[^;]*'unsafe-inline'/.test(csp), "CSP script-src must not allow 'unsafe-inline'.")

const distHtml = readFileSync(distIndexPath, 'utf8')
const inlineScripts = [...distHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .filter(m => !/\bsrc\s*=/i.test(m[0]))
  .map(m => m[1])
  .filter(code => code.trim().length > 0)

for (const code of inlineScripts) {
  const expectedHash = `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`
  assert(
    csp.includes(expectedHash),
    `CSP script-src is missing SHA-256 hash ${expectedHash} for inline script in dist/index.html.`,
  )
}

// 5. Verify /api/(.*) cannot be publicly cached
const apiRule = (vercelCfg.headers ?? []).find(h => h.source === '/api/(.*)')
assert(Boolean(apiRule), 'vercel.json must configure headers for "/api/(.*)".')
const apiHeaders = new Map((apiRule.headers ?? []).map(h => [h.key.toLowerCase(), h.value]))
assert(apiHeaders.get('cache-control')?.includes('no-store'), '/api/(.*) must set Cache-Control containing no-store.')

// 6. Verify /assets/(.*) uses immutable caching
const assetsRule = (vercelCfg.headers ?? []).find(h => h.source === '/assets/(.*)')
assert(Boolean(assetsRule), 'vercel.json must configure immutable caching for "/assets/(.*)".')
const assetsHeaders = new Map((assetsRule.headers ?? []).map(h => [h.key.toLowerCase(), h.value]))
assert(assetsHeaders.get('cache-control')?.includes('immutable'), '/assets/(.*) must set immutable caching.')

// 7. Verify HTML does not cache stale references
const htmlRule = (vercelCfg.headers ?? []).find(h => h.source === '/index.html')
assert(Boolean(htmlRule), 'vercel.json must configure no-cache for "/index.html".')

console.log(
  `Vercel verification PASSED: dist/ contains 0 JSON files; public/data/ verified ${checkedFiles} files (${manifest.total} questions, ${manifest.topics.length} topics); headers & CSP hash verified.`,
)
