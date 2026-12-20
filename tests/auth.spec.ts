import { randomBytes, scryptSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  getAuthConfig,
  isSameOrigin,
  parseCookies,
  signSessionToken,
  verifyCredentials,
  verifySessionToken,
} from '../api/_auth.ts'
import type { IncomingMessage } from 'node:http'

function hashForTest(pw: string): string {
  const salt = randomBytes(16)
  const dk = scryptSync(pw, salt, 32)
  return `scrypt:${salt.toString('hex')}:${dk.toString('hex')}`
}

function makeTestEnv() {
  return {
    AUTH_SECRET: randomBytes(32).toString('hex'),
    AUTH_MAYUR_EMAIL: 'mayur.unit@example.test',
    AUTH_MAYUR_PASSWORD_HASH: hashForTest('unit-pass-one'),
    AUTH_SAKSHI_EMAIL: 'sakshi.unit@example.test',
    AUTH_SAKSHI_PASSWORD_HASH: hashForTest('unit-pass-two'),
  }
}

describe('server-side authentication helpers (api/_auth.ts)', () => {
  it('fails closed when environment variables are missing or incomplete', () => {
    expect(getAuthConfig({}).configured).toBe(false)
    expect(verifyCredentials('a@b.c', 'pw', {})).toEqual({ status: 'unconfigured' })
    const env = makeTestEnv()
    expect(getAuthConfig({ ...env, AUTH_SECRET: 'short' }).configured).toBe(false)
    expect(getAuthConfig({ ...env, AUTH_SAKSHI_PASSWORD_HASH: 'plaintext' }).configured).toBe(false)
  })

  it('allows only configured Mayur and Sakshi accounts with case-insensitive email', () => {
    const env = makeTestEnv()
    const okMayur = verifyCredentials('  MAYUR.UNIT@EXAMPLE.TEST ', 'unit-pass-one', env)
    expect(okMayur).toEqual({
      status: 'ok',
      user: { id: 'mayur', name: 'Mayur', email: 'mayur.unit@example.test' },
    })
    const okSakshi = verifyCredentials('sakshi.unit@example.test', 'unit-pass-two', env)
    expect(okSakshi).toEqual({
      status: 'ok',
      user: { id: 'sakshi', name: 'Sakshi', email: 'sakshi.unit@example.test' },
    })
    // Wrong password, swapped password, or unknown email => denied
    expect(verifyCredentials('mayur.unit@example.test', 'unit-pass-two', env)).toEqual({ status: 'denied' })
    expect(verifyCredentials('mayur.unit@example.test', 'wrong', env)).toEqual({ status: 'denied' })
    expect(verifyCredentials('other@example.test', 'unit-pass-one', env)).toEqual({ status: 'denied' })
    expect(verifyCredentials('', '', env)).toEqual({ status: 'denied' })
  })

  it('signs and verifies HMAC session tokens and rejects tampering or expiry', () => {
    const env = makeTestEnv()
    const now = 1_700_000_000_000
    const user = { id: 'mayur' as const, name: 'Mayur', email: env.AUTH_MAYUR_EMAIL }
    const token = signSessionToken(user, env.AUTH_SECRET, now, 60)
    expect(verifySessionToken(token, env.AUTH_SECRET, now + 30_000)).toEqual(user)
    expect(verifySessionToken(token, env.AUTH_SECRET, now + 61_000)).toBeNull()
    expect(verifySessionToken(token, randomBytes(32).toString('hex'), now + 1000)).toBeNull()
    const [payload, sig] = token.split('.')
    const tampered = `${payload}x.${sig}`
    expect(verifySessionToken(tampered, env.AUTH_SECRET, now + 1000)).toBeNull()
    const parsed = parseCookies(`foo=bar; ccpp_session=${encodeURIComponent(token)}`)
    expect(parsed.ccpp_session).toBe(token)
  })

  it('checks same-origin header strictly when Origin is present', () => {
    const okReq = { headers: { origin: 'https://example.com', host: 'example.com' } } as IncomingMessage
    const badReq = { headers: { origin: 'https://evil.example', host: 'example.com' } } as IncomingMessage
    const noOrigin = { headers: { host: 'example.com' } } as IncomingMessage
    expect(isSameOrigin(okReq)).toBe(true)
    expect(isSameOrigin(badReq)).toBe(false)
    expect(isSameOrigin(noOrigin)).toBe(true)
  })
})
