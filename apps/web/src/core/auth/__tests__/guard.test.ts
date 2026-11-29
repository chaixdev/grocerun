import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAuth } from '../guard'
import { hasDurableIdentity, isAuthenticated } from '../session'
import { getOidc } from '../oidc'

vi.mock('../session', () => ({
  isAuthenticated: vi.fn(),
  hasDurableIdentity: vi.fn(),
}))

vi.mock('../oidc', () => ({
  getOidc: vi.fn(),
}))

function setOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online)
}

describe('requireAuth', () => {
  beforeEach(() => {
    vi.mocked(isAuthenticated).mockReset()
    vi.mocked(getOidc).mockReset()
    vi.mocked(hasDurableIdentity).mockReset()
    vi.mocked(hasDurableIdentity).mockReturnValue(false)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('allows protected routes when cache auth exists (fast path)', async () => {
    vi.mocked(isAuthenticated).mockReturnValue(true)
    await expect(requireAuth()).resolves.toBeUndefined()
  })

  it('allows protected routes when live OIDC is logged in (slow path)', async () => {
    vi.mocked(isAuthenticated).mockReturnValue(false)
    vi.mocked(getOidc).mockResolvedValue({ isUserLoggedIn: true } as unknown as Awaited<ReturnType<typeof getOidc>>)

    await expect(requireAuth()).resolves.toBeUndefined()
  })

  it('allows an expired-token offline cold boot when durable identity exists', async () => {
    setOnline(false)
    vi.mocked(isAuthenticated).mockReturnValue(false)
    vi.mocked(hasDurableIdentity).mockReturnValue(true)

    await expect(requireAuth()).resolves.toBeUndefined()
    expect(getOidc).not.toHaveBeenCalled()
  })

  it('redirects to login when online, unauthenticated, and only a stale identity remains', async () => {
    setOnline(true)
    vi.mocked(isAuthenticated).mockReturnValue(false)
    vi.mocked(hasDurableIdentity).mockReturnValue(true)
    vi.mocked(getOidc).mockResolvedValue({ isUserLoggedIn: false } as unknown as Awaited<ReturnType<typeof getOidc>>)

    await expect(requireAuth()).rejects.toMatchObject({ options: { to: '/login' } })
  })

  it('redirects to login when both cache and live OIDC fail', async () => {
    vi.mocked(isAuthenticated).mockReturnValue(false)
    vi.mocked(getOidc).mockResolvedValue({ isUserLoggedIn: false } as unknown as Awaited<ReturnType<typeof getOidc>>)

    await expect(requireAuth()).rejects.toMatchObject({ options: { to: '/login' } })
  })

  it('redirects to login when OIDC lookup itself fails', async () => {
    vi.mocked(isAuthenticated).mockReturnValue(false)
    vi.mocked(getOidc).mockRejectedValue(new Error('OIDC init failed'))

    await expect(requireAuth()).rejects.toMatchObject({ options: { to: '/login' } })
  })
})
