import { describe, expect, it, vi } from 'vitest'
import { registerAppServiceWorker } from '../register'

const CLEAN_URL = 'https://grocerun.example/lists/abc'

describe('registerAppServiceWorker', () => {
  it('registers the service worker on a normal app URL', async () => {
    const register = vi.fn()

    const result = await registerAppServiceWorker({ register, testMode: false, url: CLEAN_URL })

    expect(register).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ registered: true })
  })

  it.each([
    ['authorization code query param', 'https://grocerun.example/?code=abc123&state=xyz'],
    ['state query param alone', 'https://grocerun.example/?state=xyz'],
    ['authorization code fragment', 'https://grocerun.example/#code=abc123'],
    ['OIDC error response', 'https://grocerun.example/?error=invalid_grant'],
  ])('defers registration on an OIDC callback (%s)', async (_label, url) => {
    const register = vi.fn()

    const result = await registerAppServiceWorker({ register, testMode: false, url })

    expect(register).not.toHaveBeenCalled()
    expect(result).toEqual({ registered: false, deferred: 'oidc-callback' })
  })

  it('defers registration in test mode even on a clean URL', async () => {
    const register = vi.fn()

    const result = await registerAppServiceWorker({ register, testMode: true, url: CLEAN_URL })

    expect(register).not.toHaveBeenCalled()
    expect(result).toEqual({ registered: false, deferred: 'test-mode' })
  })

  it('does not treat unrelated query params as an OIDC callback', async () => {
    const register = vi.fn()

    const result = await registerAppServiceWorker({
      register,
      testMode: false,
      url: 'https://grocerun.example/lists/abc?storeId=123&decode=1',
    })

    expect(register).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ registered: true })
  })
})
