type CachedAuthUser = {
  sub: string
  name?: string
  email?: string
  picture?: string
}

type CachedAuth = {
  accessToken: string
  user: CachedAuthUser
  expiresAt: number
}

const AUTH_TOKEN_CACHE_KEY = 'grocerun:auth-token-cache'
const AUTH_FALLBACK_KEY = 'grocerun:auth-fallback'
const AUTH_LOGOUT_IN_PROGRESS_KEY = 'grocerun:auth-logout-in-progress'
const AUTH_CACHE_EXPIRY_SKEW_MS = 60_000
const AUTH_LOGOUT_RESEED_BLOCK_MS = 30_000

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3 || !parts[1]) return null
    return JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return null
  }
}

function getTokenExpiresAt(token: string): number | null {
  const payload = decodeJwtPayload(token)
  if (!payload || typeof payload.exp !== 'number') return null
  return payload.exp * 1000
}

export function isTokenFresh(expiresAt: number): boolean {
  return expiresAt > Date.now() + AUTH_CACHE_EXPIRY_SKEW_MS
}

export function clearCachedAuth(): void {
  try { localStorage.removeItem(AUTH_TOKEN_CACHE_KEY) } catch { /* noop */ }
}

export function markAuthFallbackAvailable(): void {
  try { localStorage.setItem(AUTH_FALLBACK_KEY, 'true') } catch { /* noop */ }
}

export function consumeAuthFallbackFlag(): boolean {
  try {
    if (localStorage.getItem(AUTH_FALLBACK_KEY) !== 'true') return false
    localStorage.removeItem(AUTH_FALLBACK_KEY)
    return true
  } catch {
    return false
  }
}

export function hasRecentLogoutInProgress(): boolean {
  try {
    const raw = localStorage.getItem(AUTH_LOGOUT_IN_PROGRESS_KEY)
    if (!raw) return false
    const startedAt = Number(raw)
    if (!Number.isFinite(startedAt)) {
      localStorage.removeItem(AUTH_LOGOUT_IN_PROGRESS_KEY)
      return false
    }
    if (Date.now() - startedAt > AUTH_LOGOUT_RESEED_BLOCK_MS) {
      localStorage.removeItem(AUTH_LOGOUT_IN_PROGRESS_KEY)
      return false
    }
    return true
  } catch {
    return false
  }
}

export function beginAuthLogout(): void {
  clearCachedAuth()
  try {
    localStorage.removeItem(AUTH_FALLBACK_KEY)
    localStorage.setItem(AUTH_LOGOUT_IN_PROGRESS_KEY, String(Date.now()))
  } catch { /* noop */ }
}

export function clearAuthLogoutMarker(): void {
  try { localStorage.removeItem(AUTH_LOGOUT_IN_PROGRESS_KEY) } catch { /* noop */ }
}

export function writeCachedAuth(params: { accessToken: string; user: CachedAuthUser }): void {
  if (hasRecentLogoutInProgress()) return
  const expiresAt = getTokenExpiresAt(params.accessToken)
    if (!expiresAt || !isTokenFresh(expiresAt)) {
    clearCachedAuth()
    return
  }

  try {
    clearAuthLogoutMarker()
    localStorage.setItem(AUTH_TOKEN_CACHE_KEY, JSON.stringify({
      accessToken: params.accessToken,
      user: params.user,
      expiresAt,
    } satisfies CachedAuth))
  } catch { /* storage unavailable */ }
}

export function readCachedAuth(): CachedAuth | null {
  try {
    const raw = localStorage.getItem(AUTH_TOKEN_CACHE_KEY)
    if (!raw) return null
    // SAFETY: JSON.parse returns `any`; the shape is validated field-by-field by the typeof checks immediately below (lines 113-117), which clear the cache and return null on any mismatch
    const value = JSON.parse(raw) as Partial<CachedAuth>
    if (
      typeof value.accessToken !== 'string' ||
      typeof value.expiresAt !== 'number' ||
      !value.user ||
      typeof value.user.sub !== 'string'
    ) {
      clearCachedAuth()
      return null
    }
    if (!isTokenFresh(value.expiresAt)) {
      clearCachedAuth()
      return null
    }
    // SAFETY: the typeof checks above (lines 113-117) verified accessToken (string), expiresAt (number), and user.sub (string) are all present, so value is a complete CachedAuth
    return value as CachedAuth
  } catch {
    clearCachedAuth()
    return null
  }
}

export function getCachedAccessToken(): string | null {
  return readCachedAuth()?.accessToken ?? null
}

export function getCachedUser(): CachedAuthUser | null {
  return readCachedAuth()?.user ?? null
}

/**
 * Decode token claims for diagnostics (no verification).
 * Returns expiresAt (ms) and sub, or nulls if the token can't be decoded.
 */
export function getTokenDiagnostics(token: string | null): {
  expiresAt: number | null
  sub: string | null
} {
  const payload = token ? decodeJwtPayload(token) : null
  if (!payload) return { expiresAt: null, sub: null }
  const expiresAt = typeof payload.exp === 'number' ? payload.exp * 1000 : null
  const sub = typeof payload.sub === 'string' ? payload.sub : null
  return { expiresAt, sub }
}
