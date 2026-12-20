import fs from 'node:fs'
import path from 'node:path'

// On Vercel deployments, remove static dist/data so every /data/* request
// MUST pass through the authenticated /api/data serverless endpoint instead
// of being served directly from the public CDN.
const distData = path.resolve(process.cwd(), 'dist', 'data')
if (fs.existsSync(distData)) {
  fs.rmSync(distData, { recursive: true, force: true })
  console.log('Removed dist/data so /data/* is gated exclusively by /api/data.')
} else {
  console.log('dist/data not present; nothing to remove.')
}
