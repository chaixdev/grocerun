import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Outlet, createRootRoute, Link } from '@tanstack/react-router'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import type { QueryClient } from '@tanstack/react-query'
import { Header } from '@/components/header'
import { ThemeProvider } from '@/components/theme-provider'
import { ResponsiveShell } from '@/components/layout/responsive-shell'
import { Toaster } from '@/components/ui/sonner'
import { DiagnosticsGate } from '@/components/diagnostics-gate'
import { PageLoading } from '@/components/ui/page-loading'
import { ErrorComponent } from '@/components/error-boundary'
import {
  AuthProvider,
  OfflineAuthenticatedShell,
  OidcInitializationGate,
  bootstrapOidc,
  getAccountKey,
  hasDurableIdentity,
  isTestMode as checkTestMode,
  readDurableIdentity,
  refreshAccessToken,
  useAuth,
  useLiveAuth,
  type UseAuthState,
} from '@/core/auth'
import { resolveOidcConfig } from '@/core/auth/oidc-config'
import { api } from '@/core/lib/api'
import {
  createAccountPersister,
  createAppQueryClient,
  deleteLegacyRxDbDatabases,
  shouldDehydrateMutation,
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_MAX_AGE_MS,
} from '@/core/query'
import { OutboxProvider, useOutboxEngine } from '@/core/outbox'
import { startForegroundSyncStream } from '@/core/sse'
import { registerAppServiceWorker } from '@/core/pwa'

const isTestMode = typeof window !== 'undefined'
  && (() => { try { return checkTestMode() } catch { return false } })()

declare global {
  interface Window {
    __GROCERUN_CONFIG__?: {
      clientId: string;
      clientSecret?: string;
      issuerUri?: string;
    };
  }
}

const oidcConfig = window.__GROCERUN_CONFIG__ ?? {
  clientId: import.meta.env.VITE_OIDC_CLIENT_ID,
  clientSecret: import.meta.env.VITE_OIDC_CLIENT_SECRET,
  issuerUri: import.meta.env.VITE_OIDC_ISSUER_URI,
};

const { isGoogle, bootstrapConfig } = resolveOidcConfig(oidcConfig, {});

if (oidcConfig.clientSecret && !isGoogle) {
  console.warn('[grocerun] clientSecret is set but issuer is not Google — secret will be ignored. Standard OIDC providers use PKCE without a client secret.')
}

if (isTestMode) {
  console.warn('[grocerun] Test mode detected — bootstrapping OIDC with mock implementation')
}
bootstrapOidc(
  isTestMode
    ? {
        implementation: "mock",
        isUserInitiallyLoggedIn: true,
        BASE_URL: import.meta.env.BASE_URL,
        decodedIdToken_mock: {
          sub: 'test-playwright-user',
          name: 'Playwright Test User',
          email: 'test@playwright.dev',
        },
      }
    : {
        ...bootstrapConfig,
        sessionRestorationMethod: "full page redirect",
        BASE_URL: import.meta.env.BASE_URL,
        scopes: ["profile", "email"],
      }
)

function NotFoundPage() {
  return (
    <div className="flex h-[60vh] flex-col items-center justify-center gap-4">
      <h1 className="text-6xl font-bold text-muted-foreground">404</h1>
      <p className="text-lg text-muted-foreground">This page doesn&apos;t exist.</p>
      <Link to="/" className="text-sm text-primary hover:underline">
        Go home
      </Link>
    </div>
  )
}

export const Route = createRootRoute({
  component: RootLayout,
  errorComponent: ErrorComponent,
  notFoundComponent: NotFoundPage,
})

function RootLayout() {
  // Register the offline app shell once the first load settles, i.e. after
  // `bootstrapOidc()` has run and the OIDC gate has had its chance to exchange
  // an authorization code. `registerAppServiceWorker` skips callback URLs and
  // test mode, so an `autoUpdate` reload can never abort an OIDC login.
  useEffect(() => {
    const register = () => {
      void registerAppServiceWorker({ testMode: isTestMode }).catch((error) => {
        console.error('[grocerun] Service worker registration failed:', error)
      })
    }
    if (document.readyState === 'complete') {
      register()
      return
    }
    window.addEventListener('load', register, { once: true })
    return () => window.removeEventListener('load', register)
  }, [])

  const content = isTestMode ? <TestShell /> : <LiveRoot />
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {content}
    </ThemeProvider>
  )
}

/**
 * Chooses between the offline durable-identity shell and the live OIDC gate.
 * The offline decision is taken once at cold boot. When connectivity returns,
 * the transition is coordinated here instead of inside the offline shell: the
 * live session is renewed first so the tree is not unmounted mid-outbox-flush
 * with an uninitialized OIDC runtime (M-5).
 */
function LiveRoot() {
  const [offlineBoot] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false && hasDurableIdentity(),
  )
  const [useOfflineShell, setUseOfflineShell] = useState(offlineBoot)
  const [offlineIdentity] = useState(() => (offlineBoot ? readDurableIdentity() : null))
  const reloadRequestedRef = useRef(false)

  useEffect(() => {
    if (!useOfflineShell) return

    const handleOnline = () => {
      void (async () => {
        // Hand the tree back only once the live session is usable, so the
        // OutboxProvider flush that follows has a fresh access token.
        const token = await refreshAccessToken()
        if (token) {
          setUseOfflineShell(false)
          return
        }
        // `bootstrapOidc()` never settled during the offline cold boot, so the
        // live gate cannot take over in place. A clean reload boots it with a
        // network connection instead of racing an uncoordinated unmount.
        if (!reloadRequestedRef.current) {
          reloadRequestedRef.current = true
          window.location.reload()
        }
      })()
    }

    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [useOfflineShell])

  if (useOfflineShell && offlineIdentity) {
    return (
      <OfflineAuthenticatedShell identity={offlineIdentity}>
        <AuthenticatedShell />
      </OfflineAuthenticatedShell>
    )
  }

  return (
    <OidcInitializationGate fallback={<PageLoading />}>
      <LiveAuthGate />
    </OidcInitializationGate>
  )
}

/** Publishes the live OIDC-backed auth value to the context-backed `useAuth()`. */
function LiveAuthGate() {
  const auth = useLiveAuth()
  return (
    <AuthProvider value={auth}>
      <AuthenticatedShell />
    </AuthProvider>
  )
}

/** Test-mode shell — provides synthetic user data without requiring oidc-spa.
 *
 * Identity is derived from the injected test JWT (`getAccountKey()`), not a
 * constant, so the per-account query cache/outbox are scoped exactly like a
 * real multi-user session. Account-switch/revocation journeys depend on this
 * isolation (AC-009). */
function TestShell() {
  const value = useMemo<UseAuthState>(() => {
    const accountKey = getAccountKey() ?? 'test-playwright-user'
    const isPrimary = accountKey === 'test-playwright-user'
    return {
      isAuthenticated: true,
      isLoading: false,
      initializationError: null,
      user: {
        sub: accountKey,
        name: isPrimary ? 'Test User' : 'Test User 2',
        email: isPrimary ? 'test@playwright.dev' : 'test2@playwright.dev',
      },
      accountKey,
      login: () => {},
      logout: () => {},
    }
  }, [])
  const testUser = value.user ?? undefined

  return (
    <AuthProvider value={value}>
      <AccountQueryCache accountKey={value.accountKey ?? 'test-playwright-user'}>
        <Header user={testUser} />
        <ResponsiveShell user={testUser}>
          <Outlet />
        </ResponsiveShell>
        <Toaster />
        <DiagnosticsGate />
      </AccountQueryCache>
    </AuthProvider>
  )
}

function AuthenticatedShell() {
  const { isAuthenticated, user: authUser, accountKey } = useAuth()

  // Fetch DB user profile for avatar/name — prefers DB values over OIDC
  // token claims so that profile edits (e.g. updated avatar URL) are
  // reflected in the app bar.  Falls back to OIDC claims while loading
  // or if the API call fails.
  const [dbUser, setDbUser] = useState<{ name: string | null; image: string | null } | undefined>()
  useEffect(() => {
    if (!isAuthenticated || !authUser) {
      setDbUser(undefined)
      return
    }
    let cancelled = false
    api.get<{ name: string | null; image: string | null }>('/users/me')
      .then((u) => { if (!cancelled) setDbUser(u) })
      .catch((err) => { if (!cancelled) console.error('[grocerun] Failed to load DB user for app bar:', err) })
    return () => { cancelled = true }
  }, [isAuthenticated, authUser])

  const user = isAuthenticated && authUser
    ? {
        name: dbUser?.name || authUser.name,
        email: authUser.email,
        image: dbUser?.image || authUser.picture,
      }
    : undefined

  const shell = (
    <>
      <Header user={user} />
      <ResponsiveShell user={user}>
        <Outlet />
      </ResponsiveShell>
      <Toaster />
      <DiagnosticsGate />
    </>
  )

  if (!accountKey) return shell

  return (
    <AccountQueryCache key={accountKey} accountKey={accountKey}>
      {shell}
    </AccountQueryCache>
  )
}

/**
 * Per-account persisted TanStack Query cache plus foreground SSE invalidation.
 * Keyed by `accountKey` so switching accounts cannot hydrate another user's
 * cache (AC-009).
 */
function AccountQueryCache({
  accountKey,
  children,
}: {
  accountKey: string
  children: ReactNode
}) {
  const [queryClient] = useState(() => createAppQueryClient())
  const persister = useMemo(() => createAccountPersister(accountKey), [accountKey])
  const persistOptions = useMemo(() => ({
    persister,
    buster: QUERY_CACHE_BUSTER,
    maxAge: QUERY_CACHE_MAX_AGE_MS,
    dehydrateOptions: { shouldDehydrateMutation },
  }), [persister])

  // Drop pre-pivot RxDB databases once per account mount (AC-010). Cleanup is
  // best-effort and never blocks rendering.
  useEffect(() => {
    void deleteLegacyRxDbDatabases()
  }, [accountKey])

  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <OutboxProvider accountKey={accountKey}>
        <ForegroundSyncInvalidator queryClient={queryClient} />
        {children}
      </OutboxProvider>
    </PersistQueryClientProvider>
  )
}

function ForegroundSyncInvalidator({ queryClient }: { queryClient: QueryClient }) {
  const engine = useOutboxEngine()

  useEffect(() => {
    // Test mode uses the same real REST/SSE stack as production; the synthetic
    // identity only replaces OIDC. Keeping the stream live is what makes
    // multi-context convergence journeys observable in E2E (AC-005).
    const stream = startForegroundSyncStream({
      queryClient,
      onHouseholdRemoved: (householdId) => {
        void engine.purgeHouseholdFromOutbox(householdId)
      },
    })
    return () => stream.stop()
  }, [queryClient, engine])
  return null
}
