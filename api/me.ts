import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  getSessionFromRequest,
  isSecureRequest,
  logAuthEvent,
  makeClearCookieHeader,
  sendJson,
} from './_auth.ts'

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(
      res,
      405,
      { authenticated: false, error: 'Method not allowed.' },
      { Allow: 'GET, HEAD' },
    )
    return
  }

  const { configured, user, expiresAt, hadCookie } = getSessionFromRequest(req)
  if (!configured) {
    logAuthEvent('config_missing', req)
    sendJson(res, 500, {
      authenticated: false,
      error: 'Authentication service is not configured on this server.',
    })
    return
  }

  if (!user) {
    const extra: Record<string, string | string[]> = { Vary: 'Cookie' }
    if (hadCookie) {
      extra['Set-Cookie'] = makeClearCookieHeader(isSecureRequest(req))
    }
    if (req.method === 'HEAD') {
      res.statusCode = 401
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Vary', 'Cookie')
      if (hadCookie) {
        res.setHeader('Set-Cookie', makeClearCookieHeader(isSecureRequest(req)))
      }
      res.end()
      return
    }
    sendJson(res, 401, { authenticated: false }, extra)
    return
  }

  if (req.method === 'HEAD') {
    res.statusCode = 200
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Vary', 'Cookie')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end()
    return
  }

  sendJson(res, 200, { authenticated: true, user, expiresAt }, { Vary: 'Cookie' })
}
