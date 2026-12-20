import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const sourceDir = resolve('..', 'APTI WEBSITE')
const manifestPath = resolve('public', 'data', 'manifest.json')

if (existsSync(sourceDir)) {
  const res = spawnSync(
    process.execPath,
    [resolve('scripts', 'build-data.mjs'), sourceDir, resolve('public', 'data')],
    { stdio: 'inherit' },
  )
  process.exit(res.status ?? 1)
}

if (existsSync(manifestPath)) {
  console.log('Using committed public/data/manifest.json (sibling APTI WEBSITE not present).')
  process.exit(0)
}

console.error('Error: Neither ../APTI WEBSITE nor public/data/manifest.json was found.')
process.exit(1)
