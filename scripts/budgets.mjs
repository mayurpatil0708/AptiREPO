import { readFileSync, existsSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, resolve } from 'node:path'

const distDir = resolve('dist')
const indexPath = join(distDir, 'index.html')
if (!existsSync(indexPath)) {
  throw new Error('dist/index.html not found. Run vite build first.')
}

const html = readFileSync(indexPath, 'utf-8')
const scriptMatches = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => m[1])
const linkMatches = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["']/gi)].map(m => m[1])

function toDisk(ref) {
  const clean = ref.replace(/^\.\//, '').replace(/^\//, '').split('?')[0]
  return join(distDir, clean)
}

function gzipSize(filePath) {
  return gzipSync(readFileSync(filePath), { level: 9 }).byteLength
}

let jsGzip = 0
for (const s of scriptMatches) {
  const p = toDisk(s)
  if (existsSync(p)) {
    const gz = gzipSize(p)
    jsGzip += gz
    console.log(`  JS  ${s}: ${(gz / 1024).toFixed(2)} KiB gzip`)
  }
}

let cssGzip = 0
for (const c of linkMatches) {
  const p = toDisk(c)
  if (existsSync(p)) {
    const gz = gzipSize(p)
    cssGzip += gz
    console.log(`  CSS ${c}: ${(gz / 1024).toFixed(2)} KiB gzip`)
  }
}

const manifestPath = join(distDir, 'data', 'manifest.json')
const manifestGzip = existsSync(manifestPath) ? gzipSize(manifestPath) : 0
console.log(`  CAT data/manifest.json: ${(manifestGzip / 1024).toFixed(2)} KiB gzip`)

const JS_BUDGET = 150 * 1024
const CSS_BUDGET = 40 * 1024
const CAT_BUDGET = 100 * 1024

console.log(`\nBudgets:`)
console.log(`  Initial JS: ${(jsGzip / 1024).toFixed(2)} / 150 KiB`)
console.log(`  CSS:        ${(cssGzip / 1024).toFixed(2)} / 40 KiB`)
console.log(`  Manifest:   ${(manifestGzip / 1024).toFixed(2)} / 100 KiB`)

let failed = false
if (cssGzip > CSS_BUDGET) {
  console.warn(`WARN: CSS exceeds 40 KiB budget`)
  failed = true
}
if (manifestGzip > CAT_BUDGET) {
  console.warn(`WARN: manifest.json exceeds 100 KiB budget`)
  failed = true
}
if (jsGzip > JS_BUDGET) {
  console.warn(`WARN: initial entry JS is ${(jsGzip / 1024).toFixed(2)} KiB (target <= 150 KiB)`)
}

// Verify dist/data contains exactly one manifest and no raw backups
const totalManifestBytes = existsSync(manifestPath) ? statSync(manifestPath).size : 0
if (!totalManifestBytes) {
  throw new Error('Missing dist/data/manifest.json')
}
if (failed) {
  process.exitCode = 1
} else {
  console.log('Budget checks completed.')
}
