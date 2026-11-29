/**
 * Deferred app-shell service-worker registration.
 *
 * `vite-plugin-pwa` runs in `autoUpdate` mode, which reloads the page when a
 * new worker takes control. That reload must never happen while `oidc-spa` is
 * exchanging an authorization code (`?code=&state=`), otherwise the callback
 * aborts with `invalid_grant`. Registration is therefore skipped entirely on
 * callback URLs and on the next normal open/reload instead.
 */

import { isTestMode } from '@/core/auth'

const OIDC_CALLBACK_PARAMS = ['code', 'state', 'error']

/** Injectable registration seam; defaults to `virtual:pwa-register`. */
export type ServiceWorkerRegister = (options?: {
  onRegisterError?: (error: unknown) => void
}) => unknown

export type ServiceWorkerDeferralReason = 'test-mode' | 'oidc-callback'

export type RegisterServiceWorkerResult =
  | { registered: true }
  | { registered: false; deferred: ServiceWorkerDeferralReason }

export type RegisterServiceWorkerOptions = {
  /** Test-only override; production uses the PWA virtual module. */
  register?: ServiceWorkerRegister
  /** Defaults to `isTestMode()` (`sessionStorage` token detection). */
  testMode?: boolean
  /** Defaults to `window.location.href`. */
  url?: string
}

/**
 * True when the URL carries OIDC authorization-response parameters, in either
 * the query string or the hash fragment (implicit flow). Exact parameter names
 * are checked so unrelated params such as `decode` are not misread as `code`.
 */
export function hasOidcCallbackParams(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url, 'http://localhost')
  } catch {
    return false
  }
  if (OIDC_CALLBACK_PARAMS.some((name) => parsed.searchParams.has(name))) return true

  const fragment = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash
  if (!fragment) return false
  const hashParams = new URLSearchParams(fragment)
  return OIDC_CALLBACK_PARAMS.some((name) => hashParams.has(name))
}

async function loadDefaultRegister(): Promise<ServiceWorkerRegister> {
  const { registerSW } = await import('./register-sw')
  return registerSW
}

export async function registerAppServiceWorker(
  options: RegisterServiceWorkerOptions = {},
): Promise<RegisterServiceWorkerResult> {
  const {
    register,
    testMode = isTestMode(),
    url = typeof window === 'undefined' ? '' : window.location.href,
  } = options

  if (testMode) return { registered: false, deferred: 'test-mode' }
  if (hasOidcCallbackParams(url)) return { registered: false, deferred: 'oidc-callback' }

  const registerFn = register ?? await loadDefaultRegister()
  await registerFn({
    onRegisterError: (error) => {
      console.error('[grocerun] Service worker registration failed:', error)
    },
  })

  return { registered: true }
}
