import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  PayloadTooLargeError,
  UnsupportedMediaTypeError,
  checkDistributedLoginRateLimit,
  getAuthConfig,
  isSameOrigin,
  isSecureRequest,
  logAuthEvent,
  makeSessionCookieHeader,
  readJsonBody,
  sendJson,
  signSessionToken,
  verifyCredentials,
} from './_auth.ts'

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { authenticated: false, error: 'Method not allowed.' }, { Allow: 'POST' })
    return
  }

  if (!isSameOrigin(req)) {
    logAuthEvent('login_csrf_denied', req)
    sendJson(res, 403, { authenticated: false, error: 'Access denied.' })
    return
  }

  const rateLimit = await checkDistributedLoginRateLimit(req)
  if (!rateLimit.allowed) {
    const retryAfter = String(rateLimit.retryAfterSeconds ?? 60)
    logAuthEvent('login_rate_limited', req, { retryAfterSeconds: Number(retryAfter) })
    sendJson(
      res,
      429,
      { authenticated: false, error: 'Too many sign-in attempts. Please try again later.' },
      { 'Retry-After': retryAfter },
    )
    return
  }

  let body: unknown
  try {
    body = await readJsonBody(req, 4096)
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(res, 413, { authenticated: false, error: 'Request payload too large.' })
      return
    }
    if (err instanceof UnsupportedMediaTypeError) {
      sendJson(res, 415, { authenticated: false, error: 'Unsupported content type.' })
      return
    }
    sendJson(res, 400, { authenticated: false, error: 'Invalid request body.' })
    return
  }

  const record = body as Record<string, unknown>
  const email = typeof record.email === 'string' ? record.email : ''
  const password = typeof record.password === 'string' ? record.password : ''

  const result = verifyCredentials(email, password)
  if (result.status === 'unconfigured') {
    logAuthEvent('config_missing', req)
    sendJson(res, 500, {
      authenticated: false,
      error: 'Authentication service is not configured on this server.',
    })
    return
  }

  if (result.status !== 'ok') {
    logAuthEvent('login_denied', req)
    sendJson(res, 401, {
      authenticated: false,
      error: 'Access denied. Invalid email or password.',
    })
    return
  }

  const config = getAuthConfig()
  const nowMs = Date.now()
  const token = signSessionToken(result.user, config.secret, nowMs)
  const expiresAt = nowMs + 7 * 24 * 60 * 60 * 1000
  const cookie = makeSessionCookieHeader(token, isSecureRequest(req))
  logAuthEvent('login_ok', req, { userId: result.user.id })
  sendJson(
    res,
    200,
    { authenticated: true, user: result.user, expiresAt },
    { 'Set-Cookie': cookie, Vary: 'Origin' },
  )
}
