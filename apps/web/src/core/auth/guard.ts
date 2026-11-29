import { redirect } from '@tanstack/react-router'
import { hasDurableIdentity, isAuthenticated } from './session'
import { getOidc } from './oidc'

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/**
 * Route guard: allow the route through when a valid app auth exists,
 * otherwise redirect to /login.
 *
 * Fast path (sync): check test token / fresh localStorage cache.
 * Offline path: an already-authenticated user whose short-lived JWT expired
 * while offline still carries a durable cached identity, so cached reads and
 * queued edits remain accessible (AC-008).
 * Slow path (async): check live OIDC state — needed during the post-login
 * window before persistLiveSession() has written the cache.
 */
export async function requireAuth(): Promise<void> {
  if (isAuthenticated()) return
  if (isBrowserOffline() && hasDurableIdentity()) return

  // Cache miss — could be a fresh post-login where persistLiveSession
  // hasn't run yet. Check live OIDC.
  try {
    const oidc = await getOidc()
    if (oidc.isUserLoggedIn) return
  } catch { /* fall through to redirect */ }

  throw redirect({ to: '/login' })
}
