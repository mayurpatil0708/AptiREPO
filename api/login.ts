import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  getAuthConfig,
  isSameOrigin,
  isSecureRequest,
  makeSessionCookieHeader,
  readJsonBody,
  sendJson,
  signSessionToken,
  verifyCredentials,
} from './_auth.ts'

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { authenticated: false, error: 'Method not allowed' }, { Allow: 'POST' })
    return
  }

  if (!isSameOrigin(req)) {
    sendJson(res, 403, { authenticated: false, error: 'Access denied.' })
    return
  }

  let body: unknown
  try {
    body = await readJsonBody(req)
  } catch {
    sendJson(res, 400, { authenticated: false, error: 'Invalid request body.' })
    return
  }

  const email = typeof body === 'object' && body !== null && 'email' in body ? (body as { email: unknown }).email : ''
  const password = typeof body === 'object' && body !== null && 'password' in body ? (body as { password: unknown }).password : ''

  const result = verifyCredentials(email, password)
  if (result.status === 'unconfigured') {
    sendJson(res, 500, {
      authenticated: false,
      error: 'Authentication is not configured on this server. Set AUTH_SECRET and user credentials in environment variables.',
    })
    return
  }

  if (result.status !== 'ok') {
    sendJson(res, 401, {
      authenticated: false,
      error: 'Access denied. Invalid email or password.',
    })
    return
  }

  const config = getAuthConfig()
  const token = signSessionToken(result.user, config.secret)
  const cookie = makeSessionCookieHeader(token, isSecureRequest(req))
  sendJson(res, 200, { authenticated: true, user: result.user }, { 'Set-Cookie': cookie })
}
