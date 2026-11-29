/**
 * Offline-authenticated app shell (AC-008).
 *
 * When the browser cold-boots completely offline and the short-lived JWT has
 * expired, the durable cached identity is enough to grant read/queue access.
 * This shell supplies the same `useAuth()` context shape without importing or
 * calling `useOidc()` — the OIDC runtime may never settle offline.
 *
 * Once connectivity returns, `refreshAccessToken()` is attempted and the
 * `online` listener in `__root.tsx` transitions the tree to the live
 * `OidcInitializationGate` before queued edits flush (Slice 3).
 */

import { useEffect, useMemo, type ReactNode } from 'react'
import { AuthProvider, type UseAuthState } from './auth-context'
import { logout as sessionLogout, refreshAccessToken } from './session'
import type { DurableAuthIdentity } from './token-cache'

export function OfflineAuthenticatedShell({
  identity,
  children,
}: {
  identity: DurableAuthIdentity
  children: ReactNode
}) {
  useEffect(() => {
    const handleOnline = () => {
      // Best effort — the live gate owns the authoritative restoration. This
      // simply gives a fresh token a head start before Slice 3 flush begins.
      void refreshAccessToken()
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])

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
