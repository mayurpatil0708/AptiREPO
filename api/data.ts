import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getSessionFromRequest, sendJson } from './_auth.ts'

function extractDataRelativePath(req: IncomingMessage & { query?: Record<string, string | string[] | undefined> }): string | null {
  let rawPath = ''
  if (req.query && req.query.path !== undefined) {
    rawPath = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path
  } else if (req.url) {
    const parsed = new URL(req.url, 'http://localhost')
    const queryPath = parsed.searchParams.get('path')
    if (queryPath) {
      rawPath = queryPath
    } else if (parsed.pathname.startsWith('/data/')) {
      rawPath = parsed.pathname.slice('/data/'.length)
    }
  }
  if (!rawPath) return null
  try {
    const decodedSegments = rawPath
      .split('/')
      .filter(Boolean)
      .map(seg => decodeURIComponent(seg))
    if (decodedSegments.length === 0) return null
    for (const seg of decodedSegments) {
      if (seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\') || seg.includes('\0')) {
        return null
      }
    }
    return decodedSegments.join('/')
  } catch {
    return null
  }
}

export default function handler(
  req: IncomingMessage & { query?: Record<string, string | string[] | undefined> },
  res: ServerResponse,
): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' })
    return
  }

  const { configured, user } = getSessionFromRequest(req)
  if (!configured) {
    sendJson(res, 500, { error: 'Authentication is not configured on this server.' })
    return
  }
  if (!user) {
    sendJson(res, 401, { error: 'Access denied. Please sign in.' })
    return
  }

  const rel = extractDataRelativePath(req)
  if (!rel || !rel.endsWith('.json')) {
    sendJson(res, 404, { error: 'Not found' })
    return
  }

  const dataRoot = path.resolve(process.cwd(), 'public', 'data')
  const resolved = path.resolve(dataRoot, rel)
  if (!resolved.startsWith(dataRoot + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' })
    return
  }

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    sendJson(res, 404, { error: 'Not found' })
    return
  }

  const payload = fs.readFileSync(resolved)
  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Vary', 'Cookie')
  res.setHeader(
    'Cache-Control',
    rel === 'manifest.json'
      ? 'private, no-cache'
      : 'private, max-age=31536000, immutable',
  )
  res.setHeader('Content-Length', String(payload.byteLength))
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  res.end(payload)
}
