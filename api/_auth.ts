import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

export type AuthUserId = 'mayur' | 'sakshi'

export interface AuthUser {
  id: AuthUserId
  name: string
  email: string
}

export interface EnvLike {
  [key: string]: string | undefined
}

interface ConfiguredUser extends AuthUser {
  passwordHash: string
}

export const SESSION_COOKIE_NAME = 'ccpp_session'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60 // 7 days
export const MAX_EMAIL_LENGTH = 254
export const MAX_PASSWORD_LENGTH = 1024
export const MAX_CLOCK_SKEW_MS = 60_000
const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 10
const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 15 * 60 // 15 minutes

export class PayloadTooLargeError extends Error {
  constructor(message = 'Payload too large') {
    super(message)
    this.name = 'PayloadTooLargeError'
  }
}

export class UnsupportedMediaTypeError extends Error {
  constructor(message = 'Content-Type must be application/json') {
    super(message)
    this.name = 'UnsupportedMediaTypeError'
  }
}

export function getAuthConfig(env: EnvLike = process.env): {
  configured: boolean
  secret: string
  users: ConfiguredUser[]
} {
  const secret = (env.AUTH_SECRET ?? '').trim()
  const mayurEmail = (env.AUTH_MAYUR_EMAIL ?? '').trim().toLowerCase()
  const mayurHash = (env.AUTH_MAYUR_PASSWORD_HASH ?? '').trim()
  const sakshiEmail = (env.AUTH_SAKSHI_EMAIL ?? '').trim().toLowerCase()
  const sakshiHash = (env.AUTH_SAKSHI_PASSWORD_HASH ?? '').trim()

  const users: ConfiguredUser[] = []
  if (mayurEmail && mayurEmail.length <= MAX_EMAIL_LENGTH && isValidScryptHash(mayurHash)) {
    users.push({ id: 'mayur', name: 'Mayur', email: mayurEmail, passwordHash: mayurHash })
  }
  if (sakshiEmail && sakshiEmail.length <= MAX_EMAIL_LENGTH && isValidScryptHash(sakshiHash)) {
    users.push({ id: 'sakshi', name: 'Sakshi', email: sakshiEmail, passwordHash: sakshiHash })
  }

  // Ensure both distinct authorized accounts and a strong secret are configured
  const distinctEmails = users.length === 2 && users[0]!.email !== users[1]!.email
  return {
    configured: secret.length >= 32 && distinctEmails,
    secret,
    users,
  }
}

export function isValidScryptHash(stored: string): boolean {
  const parts = stored.split(':')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const saltHex = parts[1]
  const hashHex = parts[2]
  if (!saltHex || !hashHex) return false
  return (
    /^[0-9a-f]{32,128}$/i.test(saltHex) &&
    /^[0-9a-f]{64,256}$/i.test(hashHex) &&
    saltHex.length % 2 === 0 &&
    hashHex.length % 2 === 0
  )
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (!isValidScryptHash(storedHash)) return false
  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return false
  const parts = storedHash.split(':')
  const saltHex = parts[1]
  const hashHex = parts[2]
  if (!saltHex || !hashHex) return false
  const salt = Buffer.from(saltHex, 'hex')
  const expected = Buffer.from(hashHex, 'hex')
  try {
    const derived = scryptSync(password, salt, expected.length)
    if (derived.length !== expected.length) return false
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

export function verifyCredentials(
  emailRaw: unknown,
  passwordRaw: unknown,
  env: EnvLike = process.env,
): { status: 'ok'; user: AuthUser } | { status: 'unconfigured' } | { status: 'denied' } {
  const config = getAuthConfig(env)
  if (!config.configured) return { status: 'unconfigured' }
  if (typeof emailRaw !== 'string' || typeof passwordRaw !== 'string') {
    return { status: 'denied' }
  }
  const email = emailRaw.trim().toLowerCase()
  const password = passwordRaw
  if (
    !email ||
    email.length > MAX_EMAIL_LENGTH ||
    !password ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return { status: 'denied' }
  }

  let matchedUser: ConfiguredUser | null = null
  for (const candidate of config.users) {
    const emailMatch = safeStringEqual(email, candidate.email)
    const passMatch = verifyPasswordScrypt(password, candidate.passwordHash)
    if (emailMatch && passMatch) {
      matchedUser = candidate
    }
  }

  if (!matchedUser) return { status: 'denied' }
  return {
    status: 'ok',
    user: { id: matchedUser.id, name: matchedUser.name, email: matchedUser.email },
  }
}

function safeStringEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ab.length !== bb.length) {
    timingSafeEqual(ab, Buffer.alloc(ab.length))
    return false
  }
  return timingSafeEqual(ab, bb)
}

export interface SessionTokenPayload extends AuthUser {
  iat?: number
  exp: number
}

export function signSessionToken(
  user: AuthUser,
  secret: string,
  nowMs: number = Date.now(),
  ttlSeconds: number = SESSION_TTL_SECONDS,
): string {
  const payload = {
    id: user.id,
    name: user.name,
    email: user.email,
    iat: nowMs,
    exp: nowMs + ttlSeconds * 1000,
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySessionTokenWithExpiry(
  token: string | undefined,
  secret: string,
  nowMs: number = Date.now(),
): { user: AuthUser; exp: number } | null {
  if (!token || token.length > 2048 || secret.length < 32) return null
  const dot = token.indexOf('.')
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null
  const encoded = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  if (!encoded || !sig) return null

  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url')
  if (!safeStringEqual(sig, expectedSig)) return null

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      id?: unknown
      name?: unknown
      email?: unknown
      iat?: unknown
      exp?: unknown
    }
    if (
      (parsed.id !== 'mayur' && parsed.id !== 'sakshi') ||
      typeof parsed.name !== 'string' ||
      !parsed.name ||
      parsed.name.length > 64 ||
      typeof parsed.email !== 'string' ||
      !parsed.email ||
      parsed.email.length > MAX_EMAIL_LENGTH ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= nowMs
    ) {
      return null
    }
    if (parsed.iat !== undefined) {
      if (
        typeof parsed.iat !== 'number' ||
        !Number.isFinite(parsed.iat) ||
        parsed.iat > nowMs + MAX_CLOCK_SKEW_MS ||
        parsed.exp < parsed.iat ||
        parsed.exp - parsed.iat > SESSION_TTL_SECONDS * 1000 + MAX_CLOCK_SKEW_MS
      ) {
        return null
      }
    }
    return {
      user: { id: parsed.id, name: parsed.name, email: parsed.email },
      exp: parsed.exp,
    }
  } catch {
    return null
  }
}

export function verifySessionToken(
  token: string | undefined,
  secret: string,
  nowMs: number = Date.now(),
): AuthUser | null {
  return verifySessionTokenWithExpiry(token, secret, nowMs)?.user ?? null
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!cookieHeader || cookieHeader.length > 8192) return out
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    const rawVal = part.slice(eq + 1).trim()
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    try {
      out[key] = decodeURIComponent(rawVal)
    } catch {
      out[key] = rawVal
    }
  }
  return out
}

export function getSessionFromRequest(
  req: IncomingMessage,
  env: EnvLike = process.env,
): { configured: boolean; user: AuthUser | null; expiresAt: number | null; hadCookie: boolean } {
  const config = getAuthConfig(env)
  if (!config.configured) return { configured: false, user: null, expiresAt: null, hadCookie: false }
  const cookies = parseCookies(req.headers.cookie)
  const token = cookies[SESSION_COOKIE_NAME]
  const hadCookie = typeof token === 'string' && token.length > 0
  if (!hadCookie) return { configured: true, user: null, expiresAt: null, hadCookie: false }

  const verified = verifySessionTokenWithExpiry(token, config.secret)
  if (!verified) return { configured: true, user: null, expiresAt: null, hadCookie: true }

  // Ensure the token still belongs to a currently configured authorized account with matching email
  const matched = config.users.find(
    u => u.id === verified.user.id && safeStringEqual(u.email, verified.user.email.toLowerCase()),
  )
  if (!matched) return { configured: true, user: null, expiresAt: null, hadCookie: true }

  return {
    configured: true,
    user: { id: matched.id, name: matched.name, email: matched.email },
    expiresAt: verified.exp,
    hadCookie: true,
  }
}

export function isSecureRequest(req: IncomingMessage, env: EnvLike = process.env): boolean {
  if (env.VERCEL === '1') return true
  const proto = req.headers['x-forwarded-proto']
  if (typeof proto === 'string') {
    const first = proto.split(',')[0]?.trim().toLowerCase()
    if (first === 'https') return true
    if (first === 'http') return false
  }
  const sock = req.socket as { encrypted?: boolean } | undefined
  return Boolean(sock?.encrypted)
}

function getExpectedHost(req: IncomingMessage): string | null {
  const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host
  if (!hostHeader || typeof hostHeader !== 'string') return null
  const first = hostHeader.split(',')[0]?.trim().toLowerCase()
  return first || null
}

export function isSameOrigin(req: IncomingMessage): boolean {
  const fetchSite = req.headers['sec-fetch-site']
  if (typeof fetchSite === 'string') {
    const normalized = fetchSite.trim().toLowerCase()
    if (normalized === 'cross-site') return false
  }

  const origin = req.headers.origin
  if (origin && typeof origin === 'string') {
    const expectedHost = getExpectedHost(req)
    if (!expectedHost) return false
    try {
      const parsed = new URL(origin)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
      return parsed.host.toLowerCase() === expectedHost
    } catch {
      return false
    }
  }

  const referer = req.headers.referer
  if (referer && typeof referer === 'string') {
    const expectedHost = getExpectedHost(req)
    if (!expectedHost) return false
    try {
      const parsed = new URL(referer)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
      return parsed.host.toLowerCase() === expectedHost
    } catch {
      return false
    }
  }

  return true
}

export function isJsonContentType(req: IncomingMessage): boolean {
  const ct = req.headers['content-type']
  if (!ct || typeof ct !== 'string') return false
  const mime = ct.split(';')[0]?.trim().toLowerCase()
  return mime === 'application/json'
}

export function makeSessionCookieHeader(token: string, secure: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ]
  if (secure) attrs.push('Secure')
  return attrs.join('; ')
}

export function makeClearCookieHeader(secure: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ]
  if (secure) attrs.push('Secure')
  return attrs.join('; ')
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string | string[]>,
): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v)
    }
  }
  res.end(JSON.stringify(body))
}

export function hasJsonContentLength(raw: unknown, maxBytes: number): boolean {
  if (typeof raw === 'string') return Buffer.byteLength(raw, 'utf8') <= maxBytes
  if (Buffer.isBuffer(raw)) return raw.byteLength <= maxBytes
  try {
    return Buffer.byteLength(JSON.stringify(raw), 'utf8') <= maxBytes
  } catch {
    return false
  }
}

export async function readJsonBody(
  req: IncomingMessage & { body?: unknown },
  maxBytes = 8192,
): Promise<unknown> {
  if (!isJsonContentType(req)) {
    throw new UnsupportedMediaTypeError()
  }

  const clHeader = req.headers['content-length']
  if (typeof clHeader === 'string') {
    const parsedLength = Number(clHeader)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new PayloadTooLargeError()
    }
  }

  if (req.body !== undefined) {
    if (!hasJsonContentLength(req.body, maxBytes)) {
      throw new PayloadTooLargeError()
    }
    if (Buffer.isBuffer(req.body)) {
      const text = req.body.toString('utf8')
      const parsed: unknown = text ? JSON.parse(text) : {}
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new SyntaxError('Expected JSON object')
      }
      return parsed
    }
    if (typeof req.body === 'string') {
      const parsed: unknown = req.body ? JSON.parse(req.body) : {}
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new SyntaxError('Expected JSON object')
      }
      return parsed
    }
    if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
      throw new SyntaxError('Expected JSON object')
    }
    return req.body
  }

  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) throw new PayloadTooLargeError()
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  const parsed: unknown = text ? JSON.parse(text) : {}
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SyntaxError('Expected JSON object')
  }
  return parsed
}

export function getClientIp(req: IncomingMessage): string {
  const realIp = req.headers['x-real-ip']
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64)
  }
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0]?.trim().slice(0, 64) || 'unknown'
  }
  return (req.socket?.remoteAddress ?? 'unknown').slice(0, 64)
}

function maskIpForLog(ip: string): string {
  if (ip === 'unknown') return 'unknown'
  if (ip.includes('.')) {
    const parts = ip.split('.')
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`
  }
  if (ip.includes(':')) {
    return ip.split(':').slice(0, 3).join(':') + '::'
  }
  return 'masked'
}

export function logAuthEvent(
  event: string,
  req: IncomingMessage,
  extra?: Record<string, string | number | boolean>,
): void {
  const entry = {
    ts: new Date().toISOString(),
    scope: 'auth',
    event,
    method: req.method ?? 'UNKNOWN',
    ip: maskIpForLog(getClientIp(req)),
    ...extra,
  }
  if (event.endsWith('_error') || event === 'config_missing') {
    console.error(JSON.stringify(entry))
  } else {
    console.info(JSON.stringify(entry))
  }
}

export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds?: number
  backend: 'upstash' | 'unconfigured'
}

/**
 * Distributed login rate limiter using Upstash Redis REST API when configured.
 * Never relies exclusively on in-memory serverless counters for persistence.
 * Primary recommended protection on Vercel is Vercel Firewall Rate Limiting
 * (configured in the Vercel project dashboard; see VERCEL_AUTH_SETUP.md).
 */
export async function checkDistributedLoginRateLimit(
  req: IncomingMessage,
  env: EnvLike = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<RateLimitResult> {
  const restUrl = (env.UPSTASH_REDIS_REST_URL ?? '').trim().replace(/\/+$/, '')
  const restToken = (env.UPSTASH_REDIS_REST_TOKEN ?? '').trim()
  if (!restUrl || !restToken) {
    return { allowed: true, backend: 'unconfigured' }
  }

  // Only allow HTTPS endpoints for Redis REST calls
  if (!restUrl.startsWith('https://')) {
    logAuthEvent('ratelimit_error', req, { reason: 'insecure_endpoint' })
    return { allowed: true, backend: 'upstash' }
  }

  const secret = (env.AUTH_SECRET ?? '').trim()
  const keySeed = getClientIp(req)
  const hashedKey = createHmac('sha256', secret || 'ccpp-rl-fallback')
    .update(`login:${keySeed}`)
    .digest('hex')
    .slice(0, 32)
  const redisKey = `ccpp:rl:login:${hashedKey}`

  try {
    const res = await fetchImpl(`${restUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${restToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['EXPIRE', redisKey, String(LOGIN_RATE_LIMIT_WINDOW_SECONDS), 'NX'],
        ['TTL', redisKey],
      ]),
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) {
      logAuthEvent('ratelimit_error', req, { status: res.status })
      return { allowed: true, backend: 'upstash' }
    }
    const data = (await res.json()) as Array<{ result?: unknown }>
    const count = Number(data[0]?.result ?? 0)
    const ttl = Number(data[2]?.result ?? LOGIN_RATE_LIMIT_WINDOW_SECONDS)
    if (count > LOGIN_RATE_LIMIT_MAX_ATTEMPTS) {
      return {
        allowed: false,
        retryAfterSeconds: ttl > 0 ? Math.ceil(ttl) : LOGIN_RATE_LIMIT_WINDOW_SECONDS,
        backend: 'upstash',
      }
    }
    return { allowed: true, backend: 'upstash' }
  } catch {
    logAuthEvent('ratelimit_error', req, { reason: 'network_failure' })
    return { allowed: true, backend: 'upstash' }
  }
}
