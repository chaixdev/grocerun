/**
 * Public auth facade (GROCERUN-69).
 *
 * Single import surface for application auth. Consumers should import from
 * `@/core/auth` rather than reaching into individual auth modules:
 *
 * - React components: `useAuth()` for context-backed auth state
 * - Route guards: `requireAuth()`
 * - Imperative code (api, query cache, outbox): session helpers
 *
 * `useOidc` is deliberately NOT exported here — only the live auth provider
 * reads OIDC state.
 */

export {
  isAuthenticated,
  isTestMode,
  getAccessToken,
  refreshAccessToken,
  getAccountKey,
  hasDurableIdentity,
  readDurableIdentity,
  persistLiveSession,
  logout,
  invalidateSession,
  onSessionChange,
  getApiUrl,
  getSyncUrl,
  getStreamUrl,
} from './session'
export type { AppAuthUser, SessionEvent } from './session'
export { requireAuth } from './guard'
export { useAuth, useOptionalAuth, AuthProvider } from './auth-context'
export type { UseAuthState } from './auth-context'
export { useLiveAuth } from './use-auth'
export { OfflineAuthenticatedShell } from './OfflineAuthenticatedShell'
export type { DurableAuthIdentity } from './token-cache'
// Internal but available through the barrel for the app shell and session layer.
export { bootstrapOidc, getOidc, OidcInitializationGate } from './oidc'
export { isTokenFresh, getTokenDiagnostics } from './token-cache'
