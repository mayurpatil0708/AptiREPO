import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  isSameOrigin,
  isSecureRequest,
  logAuthEvent,
  makeClearCookieHeader,
  sendJson,
} from './_auth.ts'

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'POST') {
    sendJson(res, 405, { authenticated: false, error: 'Method not allowed.' }, { Allow: 'POST' })
    return
  }

  if (!isSameOrigin(req)) {
    logAuthEvent('logout_csrf_denied', req)
    sendJson(res, 403, { authenticated: false, error: 'Access denied.' })
    return
  }

  logAuthEvent('logout_ok', req)
  sendJson(
    res,
    200,
    { authenticated: false },
    { 'Set-Cookie': makeClearCookieHeader(isSecureRequest(req)), Vary: 'Origin' },
  )
}
