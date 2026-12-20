import type { IncomingMessage, ServerResponse } from 'node:http'
import { getSessionFromRequest, sendJson } from './_auth.ts'

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { authenticated: false, error: 'Method not allowed' }, { Allow: 'GET' })
    return
  }

  const { configured, user } = getSessionFromRequest(req)
  if (!configured) {
    sendJson(res, 500, {
      authenticated: false,
      error: 'Authentication is not configured on this server.',
    })
    return
  }

  if (!user) {
    sendJson(res, 401, { authenticated: false })
    return
  }

  sendJson(res, 200, { authenticated: true, user })
}
