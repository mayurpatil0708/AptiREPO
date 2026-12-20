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
  if (mayurEmail && isValidScryptHash(mayurHash)) {
    users.push({ id: 'mayur', name: 'Mayur', email: mayurEmail, passwordHash: mayurHash })
  }
  if (sakshiEmail && isValidScryptHash(sakshiHash)) {
    users.push({ id: 'sakshi', name: 'Sakshi', email: sakshiEmail, passwordHash: sakshiHash })
  }

  return {
    configured: secret.length >= 32 && users.length === 2,
    secret,
    users,
  }
}

export function isValidScryptHash(stored: string): boolean {
  const parts = stored.split(':')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, saltHex, hashHex] = parts
  return (
    Boolean(saltHex && hashHex) &&
    /^[0-9a-f]{32,}$/i.test(saltHex!) &&
    /^[0-9a-f]{64,}$/i.test(hashHex!) &&
    saltHex!.length % 2 === 0 &&
    hashHex!.length % 2 === 0
  )
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (!isValidScryptHash(storedHash)) return false
  const [, saltHex, hashHex] = storedHash.split(':')
  const salt = Buffer.from(saltHex!, 'hex')
  const expected = Buffer.from(hashHex!, 'hex')
  const derived = scryptSync(password, salt, expected.length)
  if (derived.length !== expected.length) return false
  return timingSafeEqual(derived, expected)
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
  if (!email || !password) return { status: 'denied' }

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
    // Still run timingSafeEqual on equal-length dummy buffers to avoid short-circuit leak
    timingSafeEqual(ab, Buffer.alloc(ab.length))
    return false
  }
  return timingSafeEqual(ab, bb)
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
    exp: nowMs + ttlSeconds * 1000,
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySessionToken(
  token: string | undefined,
  secret: string,
  nowMs: number = Date.now(),
): AuthUser | null {
  if (!token || secret.length < 32) return null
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
      exp?: unknown
    }
    if (
      (parsed.id !== 'mayur' && parsed.id !== 'sakshi') ||
      typeof parsed.name !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= nowMs
    ) {
      return null
    }
    return { id: parsed.id, name: parsed.name, email: parsed.email }
  } catch {
    return null
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!cookieHeader) return out
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    const rawVal = part.slice(eq + 1).trim()
    if (!key) continue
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
): { configured: boolean; user: AuthUser | null } {
  const config = getAuthConfig(env)
  if (!config.configured) return { configured: false, user: null }
  const cookies = parseCookies(req.headers.cookie)
  const token = cookies[SESSION_COOKIE_NAME]
  return { configured: true, user: verifySessionToken(token, config.secret) }
}

export function isSecureRequest(req: IncomingMessage, env: EnvLike = process.env): boolean {
  if (env.VERCEL === '1') return true
  const proto = req.headers['x-forwarded-proto']
  if (typeof proto === 'string') return proto.split(',')[0]!.trim() === 'https'
  return false
}

export function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (!origin || typeof origin !== 'string') return true
  const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host
  if (!hostHeader || typeof hostHeader !== 'string') return false
  const expectedHost = hostHeader.split(',')[0]!.trim().toLowerCase()
  try {
    return new URL(origin).host.toLowerCase() === expectedHost
  } catch {
    return false
  }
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

export function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders?: Record<string, string | string[]>): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v)
    }
  }
  res.end(JSON.stringify(body))
}

export async function readJsonBody(req: IncomingMessage & { body?: unknown }, maxBytes = 8192): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return JSON.parse(req.body)
    return req.body
  }
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) throw new Error('Payload too large')
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}
