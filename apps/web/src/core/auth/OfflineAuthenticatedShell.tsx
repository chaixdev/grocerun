/**
 * Offline-authenticated app shell (AC-008).
 *
 * When the browser cold-boots completely offline and the short-lived JWT has
 * expired, the durable cached identity is enough to grant read/queue access.
 * This shell supplies the same `useAuth()` context shape without importing or
 * calling `useOidc()` — the OIDC runtime may never settle offline.
 *
 * Connectivity transitions are coordinated by `LiveRoot` in `__root.tsx`: it
 * renews the live OIDC session before unmounting this shell (or triggers a
 * clean reload when OIDC never initialized), so an `online` event never tears
 * the tree down mid-flush (M-5).
 */

import { useMemo, type ReactNode } from 'react'
import { AuthProvider, type UseAuthState } from './auth-context'
import { logout as sessionLogout } from './session'
import type { DurableAuthIdentity } from './token-cache'

export function OfflineAuthenticatedShell({
  identity,
  children,
}: {
  identity: DurableAuthIdentity
  children: ReactNode
}) {
  const value = useMemo<UseAuthState>(() => ({
    isAuthenticated: true,
    isLoading: false,
    initializationError: null,
    user: {
      sub: identity.sub,
      name: identity.name,
      email: identity.email,
      picture: identity.picture,
    },
    accountKey: identity.sub,
    login: () => {
      window.location.assign('/login')
    },
    logout: () => {
      // Explicit logout is the only offline path permitted to wipe identity.
      sessionLogout()
      window.location.replace('/login')
    },
  }), [identity])

  return <AuthProvider value={value}>{children}</AuthProvider>
}
