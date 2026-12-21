import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getSessionFromRequest, logAuthEvent, sendJson } from './_auth.ts'

function extractDataRelativePath(
  req: IncomingMessage & { query?: Record<string, string | string[] | undefined> },
): string | null {
  let rawPath = ''
  if (req.query && req.query.path !== undefined) {
    rawPath = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path
  } else if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost')
      const queryPath = parsed.searchParams.get('path')
      if (queryPath) {
        rawPath = queryPath
      } else if (parsed.pathname.startsWith('/data/')) {
        rawPath = parsed.pathname.slice('/data/'.length)
      }
    } catch {
      return null
    }
  }
  if (!rawPath || rawPath.length > 512) return null

  try {
    const rawSegments = rawPath.split('/').filter(Boolean)
    if (rawSegments.length === 0 || rawSegments.length > 8) return null
    const decodedSegments: string[] = []
    for (const rawSeg of rawSegments) {
      const seg = decodeURIComponent(rawSeg)
      // Reject hidden files, traversal, slashes, null bytes, control chars, or double-encoded traversal
      if (
        !seg ||
        seg === '.' ||
        seg === '..' ||
        seg.startsWith('.') ||
        seg.includes('/') ||
        seg.includes('\\') ||
        seg.includes('\0') ||
        /[\x00-\x1f\x7f]/.test(seg)
      ) {
        return null
      }
      decodedSegments.push(seg)
    }

    const joined = decodedSegments.join('/')
    if (!joined.endsWith('.json')) return null
    // Allow only manifest.json or <64-hex-version>/.../*.json
    if (joined !== 'manifest.json') {
      const first = decodedSegments[0]
      if (!first || !/^[0-9a-f]{64}$/.test(first) || decodedSegments.length < 3) {
        return null
      }
    }
    return joined
  } catch {
    return null
  }
}

export default function handler(
  req: IncomingMessage & { query?: Record<string, string | string[] | undefined> },
  res: ServerResponse,
): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD', Vary: 'Cookie' })
    return
  }

  const { configured, user } = getSessionFromRequest(req)
  if (!configured) {
    logAuthEvent('config_missing', req)
    sendJson(res, 500, { error: 'Authentication service is not configured on this server.' }, { Vary: 'Cookie' })
    return
  }
  if (!user) {
    sendJson(res, 401, { error: 'Access denied. Please sign in.' }, { Vary: 'Cookie' })
    return
  }

  const rel = extractDataRelativePath(req)
  if (!rel) {
    sendJson(res, 404, { error: 'Not found' }, { Vary: 'Cookie' })
    return
  }

  let dataRootReal: string
  try {
    dataRootReal = fs.realpathSync(path.resolve(process.cwd(), 'public', 'data'))
  } catch {
    logAuthEvent('data_root_error', req)
    sendJson(res, 500, { error: 'Data service is temporarily unavailable.' }, { Vary: 'Cookie' })
    return
  }

  const candidate = path.resolve(dataRootReal, rel)
  if (!candidate.startsWith(dataRootReal + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' }, { Vary: 'Cookie' })
    return
  }

  let resolvedReal: string
  let payload: Buffer
  try {
    resolvedReal = fs.realpathSync(candidate)
    if (!resolvedReal.startsWith(dataRootReal + path.sep)) {
      sendJson(res, 403, { error: 'Forbidden' }, { Vary: 'Cookie' })
      return
    }
    const stat = fs.statSync(resolvedReal)
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'Not found' }, { Vary: 'Cookie' })
      return
    }
    payload = fs.readFileSync(resolvedReal)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      sendJson(res, 404, { error: 'Not found' }, { Vary: 'Cookie' })
      return
    }
    logAuthEvent('data_read_error', req, { code: code ?? 'UNKNOWN' })
    sendJson(res, 500, { error: 'Failed to read requested resource.' }, { Vary: 'Cookie' })
    return
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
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
