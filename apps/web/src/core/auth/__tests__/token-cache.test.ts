import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beginAuthLogout,
  consumeAuthFallbackFlag,
  getCachedAccessToken,
  getCachedUser,
  hasDurableIdentity,
  markAuthFallbackAvailable,
  readCachedAuth,
  readDurableIdentity,
  writeCachedAuth,
} from '../token-cache'

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${encode({ alg: 'none' })}.${encode(payload)}.`
}

describe('token-cache', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useRealTimers()
  })

  it('stores and reads a fresh token', () => {
    const token = jwt({ exp: Math.floor(Date.now() / 1000) + 600 })

    writeCachedAuth({ accessToken: token, user: { sub: 'google-sub', name: 'Mobile User' } })

    expect(getCachedAccessToken()).toBe(token)
    expect(getCachedUser()).toEqual({ sub: 'google-sub', name: 'Mobile User' })
  })

  it('rejects expired tokens but keeps the durable identity for offline cold boot', () => {
    const token = jwt({ exp: Math.floor(Date.now() / 1000) - 1 })

    writeCachedAuth({ accessToken: token, user: { sub: 'google-sub', name: 'Mobile User' } })

    expect(readCachedAuth()).toBeNull()
    expect(getCachedAccessToken()).toBeNull()
    expect(hasDurableIdentity()).toBe(true)
    expect(readDurableIdentity()).toMatchObject({ sub: 'google-sub', name: 'Mobile User' })
  })

  it('clears the durable identity on explicit logout', () => {
    const token = jwt({ exp: Math.floor(Date.now() / 1000) + 600 })
    writeCachedAuth({ accessToken: token, user: { sub: 'google-sub' } })
    expect(hasDurableIdentity()).toBe(true)

    beginAuthLogout()

    expect(hasDurableIdentity()).toBe(false)
  })

  it('does not reseed cache during the logout guard window', () => {
    beginAuthLogout()
    const token = jwt({ exp: Math.floor(Date.now() / 1000) + 600 })

    writeCachedAuth({ accessToken: token, user: { sub: 'google-sub' } })

    expect(readCachedAuth()).toBeNull()
  })

  it('consumes the fallback flag only once', () => {
    markAuthFallbackAvailable()

    expect(consumeAuthFallbackFlag()).toBe(true)
    expect(consumeAuthFallbackFlag()).toBe(false)
  })
})
