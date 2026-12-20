import type { IncomingMessage, ServerResponse } from 'node:http'
import { isSameOrigin, isSecureRequest, makeClearCookieHeader, sendJson } from './_auth.ts'

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'POST') {
    sendJson(res, 405, { authenticated: false, error: 'Method not allowed' }, { Allow: 'POST' })
    return
  }

  if (!isSameOrigin(req)) {
    sendJson(res, 403, { authenticated: false, error: 'Access denied.' })
    return
  }

  sendJson(
    res,
    200,
    { authenticated: false },
    { 'Set-Cookie': makeClearCookieHeader(isSecureRequest(req)) },
  )
}
