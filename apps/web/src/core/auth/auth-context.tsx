/**
 * Context-backed auth surface.
 *
 * `useAuth()` reads the nearest provider value instead of calling `useOidc()`
 * directly. A live provider (see `use-live-auth.ts`) is used under
 * `OidcInitializationGate`, and `OfflineAuthenticatedShell` supplies the same
 * shape from durable cached identity on an offline cold boot without ever
 * touching the OIDC runtime (AC-008).
 */

import { createContext, useContext, type ReactNode } from 'react'
import type { AppAuthUser } from './session'

export type UseAuthState = {
  isAuthenticated: boolean
  isLoading: boolean
  initializationError: unknown
  user: AppAuthUser | null
  accountKey: string | null
  login: () => void
  logout: () => void
}

const AuthContext = createContext<UseAuthState | null>(null)

export function AuthProvider({
  value,
  children,
}: {
  value: UseAuthState
  children: ReactNode
}) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/**
 * Application-facing auth hook. Every authenticated (or offline-authenticated)
 * subtree is wrapped by a provider, so a missing provider is a programming
 * error rather than a silent unauthenticated state.
 */
export function useAuth(): UseAuthState {
  const value = useContext(AuthContext)
  if (!value) {
    throw new Error('useAuth() must be used within an AuthProvider or OfflineAuthenticatedShell')
  }
  return value
}

export function useOptionalAuth(): UseAuthState | null {
  return useContext(AuthContext)
}
