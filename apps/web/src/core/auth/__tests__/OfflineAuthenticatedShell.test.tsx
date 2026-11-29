import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { OfflineAuthenticatedShell } from '../OfflineAuthenticatedShell'
import { useAuth } from '../auth-context'
import { getOidc } from '../oidc'
import { refreshAccessToken } from '../session'
import type { DurableAuthIdentity } from '../token-cache'

vi.mock('../oidc', () => ({
  getOidc: vi.fn(() => Promise.reject(new Error('OIDC must not be touched offline'))),
  useOidc: vi.fn(() => { throw new Error('useOidc must not be called offline') }),
}))

vi.mock('../session', () => ({
  refreshAccessToken: vi.fn(async () => null),
  logout: vi.fn(),
}))

const identity: DurableAuthIdentity = {
  sub: 'google-sub',
  name: 'Offline Shopper',
  email: 'shopper@example.com',
  cachedAt: 1_700_000_000_000,
}

function AuthConsumer() {
  const { isAuthenticated, user, accountKey } = useAuth()
  return (
    <div>
      <span data-testid="authenticated">{String(isAuthenticated)}</span>
      <span data-testid="account">{accountKey}</span>
      <span data-testid="name">{user?.name}</span>
    </div>
  )
}

describe('OfflineAuthenticatedShell', () => {
  beforeEach(() => {
    vi.mocked(getOidc).mockClear()
    vi.mocked(refreshAccessToken).mockClear()
  })

  it('provides durable identity through useAuth without calling useOidc/getOidc', () => {
    render(
      <OfflineAuthenticatedShell identity={identity}>
        <AuthConsumer />
      </OfflineAuthenticatedShell>,
    )

    expect(screen.getByTestId('authenticated')).toHaveTextContent('true')
    expect(screen.getByTestId('account')).toHaveTextContent('google-sub')
    expect(screen.getByTestId('name')).toHaveTextContent('Offline Shopper')
    expect(getOidc).not.toHaveBeenCalled()
  })

  it('leaves the online transition to LiveRoot instead of refreshing OIDC itself', () => {
    render(
      <OfflineAuthenticatedShell identity={identity}>
        <AuthConsumer />
      </OfflineAuthenticatedShell>,
    )

    act(() => {
      window.dispatchEvent(new Event('online'))
    })

    // A duplicate `online` listener here would race the coordinated handoff in
    // `LiveRoot`, unmounting the shell mid-outbox-flush (M-5).
    expect(refreshAccessToken).not.toHaveBeenCalled()
  })
})
