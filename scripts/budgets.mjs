import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const distDir = resolve('dist')
const indexPath = join(distDir, 'index.html')
if (!existsSync(indexPath)) {
  throw new Error('dist/index.html not found. Run vite build first.')
}

const html = readFileSync(indexPath, 'utf-8')

function extractAttr(tag, attr) {
  const re = new RegExp(`\\b${attr}\\s*=\\s*["']([^"']+)["']`, 'i')
  return tag.match(re)?.[1] ?? null
}

function toDisk(ref) {
  const clean = ref.replace(/^\.\//, '').replace(/^\//, '').split('?')[0].split('#')[0]
  return join(distDir, clean)
}

function gzipSize(filePath) {
  return gzipSync(readFileSync(filePath), { level: 9 }).byteLength
}

// Collect all initial JS dependencies: both <script src="..."> and <link rel="modulepreload" href="...">
// Deduplicate by resolved disk path so no asset is ever double-counted.
const scriptRefs = []
for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
  const src = extractAttr(m[0], 'src')
  if (src) scriptRefs.push({ kind: 'entry', ref: src })
}

for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
  const rel = extractAttr(m[0], 'rel')?.toLowerCase() ?? ''
  const tokens = rel.split(/\s+/)
  if (!tokens.includes('modulepreload')) continue
  const href = extractAttr(m[0], 'href')
  if (href) scriptRefs.push({ kind: 'preload', ref: href })
}

const cssRefs = []
for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
  const rel = extractAttr(m[0], 'rel')?.toLowerCase() ?? ''
  const tokens = rel.split(/\s+/)
  if (!tokens.includes('stylesheet')) continue
  const href = extractAttr(m[0], 'href')
  if (href) cssRefs.push(href)
}

const seenJs = new Set()
let jsGzip = 0
let jsRaw = 0
const jsFiles = []
for (const { kind, ref } of scriptRefs) {
  const p = resolve(toDisk(ref))
  if (seenJs.has(p)) continue
  seenJs.add(p)
  if (!existsSync(p)) {
    throw new Error(`Referenced JS asset missing from dist: ${ref} (${p})`)
  }
  const raw = statSync(p).size
  const gz = gzipSize(p)
  jsRaw += raw
  jsGzip += gz
  jsFiles.push({ kind, ref, raw, gz })
  console.log(`  JS (${kind.padEnd(7)}) ${ref}: ${(gz / 1024).toFixed(2)} KiB gzip (${(raw / 1024).toFixed(1)} KiB raw)`)
}

const seenCss = new Set()
let cssGzip = 0
let cssRaw = 0
for (const ref of cssRefs) {
  const p = resolve(toDisk(ref))
  if (seenCss.has(p)) continue
  seenCss.add(p)
  if (!existsSync(p)) {
    throw new Error(`Referenced CSS asset missing from dist: ${ref} (${p})`)
  }
  const raw = statSync(p).size
  const gz = gzipSize(p)
  cssRaw += raw
  cssGzip += gz
  console.log(`  CSS          ${ref}: ${(gz / 1024).toFixed(2)} KiB gzip (${(raw / 1024).toFixed(1)} KiB raw)`)
}

const distManifestPath = join(distDir, 'data', 'manifest.json')
const publicManifestPath = resolve('public', 'data', 'manifest.json')
const manifestPath = existsSync(distManifestPath) ? distManifestPath : publicManifestPath
if (!existsSync(manifestPath) || !statSync(manifestPath).size) {
  throw new Error('Missing data/manifest.json in both dist/data and public/data.')
}
const manifestGzip = gzipSize(manifestPath)
console.log(`  CAT          manifest.json: ${(manifestGzip / 1024).toFixed(2)} KiB gzip`)

// Enforce strict production budgets
const JS_BUDGET = 150 * 1024
const CSS_BUDGET = 40 * 1024
const CAT_BUDGET = 100 * 1024

console.log('\nBudgets (deduplicated entry + modulepreload):')
console.log(`  Initial JS: ${(jsGzip / 1024).toFixed(2)} / 150.00 KiB gzip (${(jsRaw / 1024).toFixed(1)} KiB raw across ${jsFiles.length} files)`)
console.log(`  Initial CSS: ${(cssGzip / 1024).toFixed(2)} / 40.00 KiB gzip (${(cssRaw / 1024).toFixed(1)} KiB raw)`)
console.log(`  Manifest:    ${(manifestGzip / 1024).toFixed(2)} / 100.00 KiB gzip`)

let failed = false
if (jsGzip > JS_BUDGET) {
  console.error(`FAIL: Initial JS (${(jsGzip / 1024).toFixed(2)} KiB gzip) exceeds 150.00 KiB budget!`)
  failed = true
}
if (cssGzip > CSS_BUDGET) {
  console.error(`FAIL: Initial CSS (${(cssGzip / 1024).toFixed(2)} KiB gzip) exceeds 40.00 KiB budget!`)
  failed = true
}
if (manifestGzip > CAT_BUDGET) {
  console.error(`FAIL: manifest.json (${(manifestGzip / 1024).toFixed(2)} KiB gzip) exceeds 100.00 KiB budget!`)
  failed = true
}

// Guard against accidentally preloading chart libraries on initial page load
const badPreloads = jsFiles.filter(f => /chart|recharts|d3/i.test(f.ref))
if (badPreloads.length > 0) {
  console.error(`FAIL: Chart bundle must NOT be preloaded on initial startup: ${badPreloads.map(b => b.ref).join(', ')}`)
  failed = true
}

if (failed) {
  process.exitCode = 1
} else {
  console.log('Budget checks PASSED.')
}
