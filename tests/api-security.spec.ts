import { randomBytes, scryptSync } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import loginHandler from '../api/login.ts'
import logoutHandler from '../api/logout.ts'
import meHandler from '../api/me.ts'
import dataHandler from '../api/data.ts'
import {
  checkDistributedLoginRateLimit,
  signSessionToken,
} from '../api/_auth.ts'

function hashForTest(pw: string): string {
  const salt = randomBytes(16)
  const dk = scryptSync(pw, salt, 32)
  return `scrypt:${salt.toString('hex')}:${dk.toString('hex')}`
}

interface MockRes extends ServerResponse {
  bodyText: string
  headerMap: Map<string, string | string[]>
}

function createMockRes(): MockRes {
  const headerMap = new Map<string, string | string[]>()
  let bodyText = ''
  const res = {
    statusCode: 200,
    setHeader(key: string, val: string | string[]) {
      headerMap.set(key.toLowerCase(), val)
      return res
    },
    getHeader(key: string) {
      return headerMap.get(key.toLowerCase())
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        bodyText += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      }
      return res
    },
    get bodyText() {
      return bodyText
    },
    headerMap,
  }
  return res as unknown as MockRes
}

function createMockReq(opts: {
  method: string
  url: string
  headers?: Record<string, string>
  body?: unknown
  rawBody?: string
}): IncomingMessage & { body?: unknown; query?: Record<string, string> } {
  const ee = new EventEmitter() as IncomingMessage & { body?: unknown; query?: Record<string, string> }
  ee.method = opts.method
  ee.url = opts.url
  ee.headers = { host: 'app.example.test', ...(opts.headers ?? {}) }
  ee.socket = { remoteAddress: '203.0.113.10', encrypted: true } as IncomingMessage['socket']
  if (opts.body !== undefined) {
    ee.body = opts.body
  }
  const origSym = Symbol.asyncIterator
  ;(ee as unknown as Record<symbol, unknown>)[origSym] = async function* () {
    if (opts.rawBody !== undefined) {
      yield Buffer.from(opts.rawBody, 'utf8')
    }
  }
  return ee
}

const savedEnv = { ...process.env }

describe('API handlers security contract', () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = randomBytes(32).toString('hex')
    process.env.AUTH_MAYUR_EMAIL = 'mayur.sec@example.test'
    process.env.AUTH_MAYUR_PASSWORD_HASH = hashForTest('sec-pass-mayur')
    process.env.AUTH_SAKSHI_EMAIL = 'sakshi.sec@example.test'
    process.env.AUTH_SAKSHI_PASSWORD_HASH = hashForTest('sec-pass-sakshi')
    process.env.VERCEL = '1'
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
  })

  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k]
    }
    Object.assign(process.env, savedEnv)
  })

  it('enforces HTTP method restrictions with Allow headers', async () => {
    const rLogin = createMockRes()
    await loginHandler(createMockReq({ method: 'GET', url: '/api/login' }), rLogin)
    expect(rLogin.statusCode).toBe(405)
    expect(rLogin.headerMap.get('allow')).toBe('POST')

    const rLogout = createMockRes()
    logoutHandler(createMockReq({ method: 'GET', url: '/api/logout' }), rLogout)
    expect(rLogout.statusCode).toBe(405)
    expect(rLogout.headerMap.get('allow')).toBe('POST')

    const rMe = createMockRes()
    meHandler(createMockReq({ method: 'POST', url: '/api/me' }), rMe)
    expect(rMe.statusCode).toBe(405)
    expect(rMe.headerMap.get('allow')).toBe('GET, HEAD')

    const rData = createMockRes()
    dataHandler(createMockReq({ method: 'POST', url: '/api/data?path=manifest.json' }), rData)
    expect(rData.statusCode).toBe(405)
    expect(rData.headerMap.get('allow')).toBe('GET, HEAD')
  })

  it('rejects cross-origin and Sec-Fetch-Site cross-site requests on login and logout', async () => {
    const r1 = createMockRes()
    await loginHandler(
      createMockReq({
        method: 'POST',
        url: '/api/login',
        headers: { origin: 'https://attacker.example', 'content-type': 'application/json' },
        body: { email: 'mayur.sec@example.test', password: 'sec-pass-mayur' },
      }),
      r1,
    )
    expect(r1.statusCode).toBe(403)

    const r2 = createMockRes()
    logoutHandler(
      createMockReq({
        method: 'POST',
        url: '/api/logout',
        headers: { 'sec-fetch-site': 'cross-site' },
      }),
      r2,
    )
    expect(r2.statusCode).toBe(403)
  })

  it('enforces Content-Type JSON and request body size limits including pre-parsed req.body', async () => {
    const r415 = createMockRes()
    await loginHandler(
      createMockReq({
        method: 'POST',
        url: '/api/login',
        headers: { origin: 'https://app.example.test', 'content-type': 'text/plain' },
        rawBody: 'email=a&password=b',
      }),
      r415,
    )
    expect(r415.statusCode).toBe(415)

    const r413Parsed = createMockRes()
    await loginHandler(
      createMockReq({
        method: 'POST',
        url: '/api/login',
        headers: { origin: 'https://app.example.test', 'content-type': 'application/json' },
        body: { email: 'a@b.c', password: 'x'.repeat(5000) },
      }),
      r413Parsed,
    )
    expect(r413Parsed.statusCode).toBe(413)

    const r413Stream = createMockRes()
    await loginHandler(
      createMockReq({
        method: 'POST',
        url: '/api/login',
        headers: { origin: 'https://app.example.test', 'content-type': 'application/json' },
        rawBody: JSON.stringify({ email: 'a@b.c', password: 'y'.repeat(5000) }),
      }),
      r413Stream,
    )
    expect(r413Stream.statusCode).toBe(413)
  })

  it('sets Secure HttpOnly SameSite=Lax cookie on login and clears it on logout or stale /api/me', async () => {
    const rLogin = createMockRes()
    await loginHandler(
      createMockReq({
        method: 'POST',
        url: '/api/login',
        headers: { origin: 'https://app.example.test', 'content-type': 'application/json' },
        body: { email: 'mayur.sec@example.test', password: 'sec-pass-mayur' },
      }),
      rLogin,
    )
    expect(rLogin.statusCode).toBe(200)
    const setCookie = String(rLogin.headerMap.get('set-cookie'))
    expect(setCookie).toContain('ccpp_session=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Secure')
    expect(rLogin.headerMap.get('cache-control')).toBe('no-store')
    expect(rLogin.headerMap.get('x-content-type-options')).toBe('nosniff')

    const parsed = JSON.parse(rLogin.bodyText) as { authenticated: boolean; expiresAt: number }
    expect(parsed.authenticated).toBe(true)
    expect(typeof parsed.expiresAt).toBe('number')

    const rStale = createMockRes()
    meHandler(
      createMockReq({
        method: 'GET',
        url: '/api/me',
        headers: { cookie: 'ccpp_session=invalid.token' },
      }),
      rStale,
    )
    expect(rStale.statusCode).toBe(401)
    expect(String(rStale.headerMap.get('set-cookie'))).toContain('Max-Age=0')

    const rLogout = createMockRes()
    logoutHandler(
      createMockReq({ method: 'POST', url: '/api/logout', headers: { origin: 'https://app.example.test' } }),
      rLogout,
    )
    expect(rLogout.statusCode).toBe(200)
    expect(String(rLogout.headerMap.get('set-cookie'))).toContain('Max-Age=0')
    expect(String(rLogout.headerMap.get('set-cookie'))).toContain('Secure')
  })

  it('returns generic 500 error without exposing secret names when unconfigured', async () => {
    delete process.env.AUTH_SECRET
    const r = createMockRes()
    await loginHandler(
      createMockReq({
        method: 'POST',
        url: '/api/login',
        headers: { origin: 'https://app.example.test', 'content-type': 'application/json' },
        body: { email: 'mayur.sec@example.test', password: 'sec-pass-mayur' },
      }),
      r,
    )
    expect(r.statusCode).toBe(500)
    expect(r.bodyText).not.toContain('AUTH_SECRET')
    expect(r.bodyText).not.toContain('PASSWORD_HASH')
  })

  it('protects question JSON delivery and blocks traversal / non-versioned paths', () => {
    const r401 = createMockRes()
    dataHandler(createMockReq({ method: 'GET', url: '/data/manifest.json' }), r401)
    expect(r401.statusCode).toBe(401)
    expect(r401.headerMap.get('vary')).toBe('Cookie')

    const token = signSessionToken(
      { id: 'mayur', name: 'Mayur', email: 'mayur.sec@example.test' },
      process.env.AUTH_SECRET!,
    )
    const cookie = `ccpp_session=${encodeURIComponent(token)}`

    const rTraversal = createMockRes()
    dataHandler(
      createMockReq({
        method: 'GET',
        url: '/api/data?path=..%2F..%2Fpackage.json',
        headers: { cookie },
      }),
      rTraversal,
    )
    expect(rTraversal.statusCode).toBe(404)

    const rOk = createMockRes()
    dataHandler(
      createMockReq({
        method: 'GET',
        url: '/data/manifest.json',
        headers: { cookie },
      }),
      rOk,
    )
    expect(rOk.statusCode).toBe(200)
    expect(rOk.headerMap.get('cache-control')).toBe('private, no-cache')
    expect(rOk.headerMap.get('vary')).toBe('Cookie')
  })

  it('enforces distributed Upstash rate limit when configured and returns 429', async () => {
    const env = {
      AUTH_SECRET: process.env.AUTH_SECRET,
      UPSTASH_REDIS_REST_URL: 'https://fake-upstash.example.test',
      UPSTASH_REDIS_REST_TOKEN: 'unit-token',
    }
    const req = createMockReq({ method: 'POST', url: '/api/login' })
    const mockedFetch: typeof fetch = async () =>
      new Response(JSON.stringify([{ result: 11 }, { result: 1 }, { result: 300 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    const res = await checkDistributedLoginRateLimit(req, env, mockedFetch)
    expect(res.allowed).toBe(false)
    expect(res.backend).toBe('upstash')
    expect(res.retryAfterSeconds).toBe(300)
  })
})
