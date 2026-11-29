# Auth Restoration and Token Cache Fallback

## Purpose

Grocerun authenticates users via OIDC using `oidc-spa` (`resolveOidcConfig()` in
`apps/web/src/core/auth/oidc-config.ts`, supporting Google as default and standard
PKCE OIDC providers such as Authentik). After the initial login, every subsequent
page load triggers a session restoration attempt (`sessionRestorationMethod: "full page redirect"`).
On mobile devices, this redirect can fail silently (network conditions, third-party
cookie restrictions, or interrupted redirect cycles).

The auth layer therefore keeps two distinct pieces of state in `localStorage`:

- a **durable cached identity** (`grocerun:auth-identity`) that identifies the
  signed-in account even after the short-lived JWT expires, and
- a **bounded token cache** (`grocerun:auth-token-cache`) that lets API requests
  proceed while `oidc-spa` retries session restoration.

This document describes the auth model — live OIDC session, cached token
fallback, durable identity, and the logout guard — plus the offline boot path and
the timing rules that prevent race conditions between login, logout, and token
refresh.

## Scope and Non-Goals

### In scope

- The `resolveOidcConfig()` + `bootstrapOidc()` configuration
  (`apps/web/src/core/auth/oidc-config.ts`, `apps/web/src/routes/__root.tsx:53-86`):
  `sessionRestorationMethod: "full page redirect"`, with `__unsafe_clientSecret` /
  `__unsafe_useIdTokenAsAccessToken` enabled only when `isGoogleIssuer(issuerUri)`
  is true.
- The `OidcInitializationGate` and test-mode mock OIDC bootstrap.
- The context-backed `useAuth()` (`auth-context.tsx`) and `useLiveAuth()`.
- The durable identity + token cache (`token-cache.ts`), including storage keys,
  freshness checks, fallback flag, and the 30-second logout re-seed block.
- The route guard (`guard.ts`, `requireAuth()`).
- The offline shell (`OfflineAuthenticatedShell`) and the `LiveRoot` online
  handoff (`__root.tsx`).
- The `api.ts` 401 refresh guard.

### Out of scope / non-goals

- **OIDC protocol internals**: How `oidc-spa` negotiates the redirect is assumed
  knowledge. See [oidc-spa documentation](https://github.com/garronej/oidc-spa).
- **Backend token validation**: The server decodes and verifies the JWT on every
  request. That logic lives in `apps/server/src/auth/auth.guard.ts` and is not
  covered here.
- **Outbox flush on reconnect**: How queued edits replay is documented in
  [`outbox-and-query-sync.md`](./outbox-and-query-sync.md).
- **E2E test token setup**: Playwright injects `sessionStorage.__grocerun_test_token__`
  via `page.addInitScript()`. That is a testing concern, not part of the auth
  restoration mechanism.

## Auth State Model

```plantuml
@startuml
state "Uninitialized" as UNINIT
state "OIDC Bootstrapping" as BOOT
state "Live Session" as LIVE
state "Cached Fallback" as CACHED
state "Offline Authenticated" as OFFLINE
state "Logout Block" as LOGOUT
[*] --> UNINIT : page load
UNINIT --> BOOT : bootstrapOidc()
BOOT --> LIVE : OIDC session restored
BOOT --> CACHED : restoration failed\n& fresh cached token
BOOT --> OFFLINE : navigator.onLine = false\n& durable identity exists
LIVE --> LIVE : getAccessToken()\n→ writeCachedAuth()
LIVE --> LOGOUT : logout()
LIVE --> CACHED : reload + OIDC\nrestoration failed +\ncached token available
CACHED --> LIVE : next successful OIDC\nrestoration
CACHED --> CACHED : readCachedAuth()\nreturns cached token
CACHED --> [*] : cached token expired\n& no durable identity
OFFLINE --> LIVE : online + refreshAccessToken()\n(LiveRoot handoff)
OFFLINE --> OFFLINE : cached reads / queued edits
LOGOUT --> [*] : 30s block expires
LOGOUT --> LOGOUT : writeCachedAuth() blocked\n(hasRecentLogoutInProgress)
@enduml
```

### State definitions

| State | Meaning | Duration |
|-------|---------|----------|
| **Uninitialized** | Page loaded, no OIDC state exists. | Single event → `bootstrapOidc()` |
| **OIDC Bootstrapping** | `OidcInitializationGate` is showing `PageLoading` while `oidc-spa` attempts session restoration. | Until success or failure + fallback |
| **Live Session** | `oidc.isUserLoggedIn === true`. Token is in memory. `getAccessToken()` returns immediately. | Until logout, token expiry, or page navigation |
| **Cached Fallback** | OIDC restoration failed, but `readCachedAuth()` returned a fresh token. API requests use the cached token. | Until OIDC restoration succeeds or the token expires |
| **Offline Authenticated** | Cold boot offline with a durable identity but no fresh token. `OfflineAuthenticatedShell` supplies `useAuth()` from `grocerun:auth-identity` without calling `useOidc()`. | Until connectivity returns and `LiveRoot` hands off |
| **Logout Block** | `beginAuthLogout()` called. Cache + identity cleared. `writeCachedAuth()` returns immediately for 30 seconds. | 30 seconds |

### Transition rules summary

| From | To | Trigger | Key guard |
|------|----|---------|-----------|
| `UNINIT` | `BOOT` | `bootstrapOidc()` called in `__root.tsx` | None |
| `BOOT` | `LIVE` | `oidc-spa` completes restoration | `oidc.isUserLoggedIn === true` |
| `BOOT` | `CACHED` | Restoration failed; `readCachedAuth()` non-null | `isAuthenticated()` |
| `BOOT` | `OFFLINE` | Offline + `hasDurableIdentity()` | `LiveRoot` `offlineBoot` |
| `LIVE` | `CACHED` | Reload → OIDC restoration fails; fresh cache exists | Same as `BOOT → CACHED` |
| `LIVE` | `LOGOUT` | `logout()` → `beginAuthLogout()` | User-initiated logout |
| `CACHED` | `LIVE` | Next load → OIDC restoration succeeds | `oidc.isUserLoggedIn === true` |
| `OFFLINE` | `LIVE` | `window` `online` + successful `refreshAccessToken()` | `LiveRoot` handoff |
| `OFFLINE` | `OFFLINE` | Token expired, still offline | Durable identity remains |
| `LOGOUT` | `[*]` | 30-second re-seed block expires | `Date.now() - startedAt > 30_000` |

## Call Sequence

### Session restoration on page load

```plantuml
@startuml
participant "Page Load" as Page
participant "__root.tsx" as Root
participant "oidc-spa" as OIDC
participant "token-cache.ts" as Cache
participant "Google OIDC" as Google
Page->Root: window loads
Root->Root: bootstrapOidc({ sessionRestorationMethod: "full page redirect" })
alt Test mode detected
Root->OIDC: bootstrapOidc({ implementation: "mock" })
Root->Root: Render TestShell
else Real mode
Root->Root: OidcInitializationGate renders PageLoading
OIDC->Google: Full-page redirect (prompt=none)
alt Restoration succeeds
Google-->OIDC: Session restored
OIDC-->Root: useLiveAuth() → isUserLoggedIn
Root->Cache: persistLiveSession()\n→ writeCachedAuth()
Root->Root: Render AuthenticatedShell
else Restoration fails
OIDC-->Root: not logged in
alt Fresh cached token exists
Cache-->Root: readCachedAuth() → user + token
Root->Root: AuthenticatedShell with cachedUser
else No fresh token but durable identity exists
Cache-->Root: readDurableIdentity()
Root->Root: Route guard allows cached reads;\nAPI calls refresh once online
else Neither
Root->Root: requireAuth() redirects to /login
end
end
end
@enduml
```

### Offline cold boot

`LiveRoot` decides the boot mode once, at mount
(`apps/web/src/routes/__root.tsx:140-187`):

```typescript
const [offlineBoot] = useState(
  () => typeof navigator !== 'undefined' && navigator.onLine === false && hasDurableIdentity(),
)
const [useOfflineShell, setUseOfflineShell] = useState(offlineBoot)
const [offlineIdentity] = useState(() => (offlineBoot ? readDurableIdentity() : null))
```

When `offlineBoot` is true it renders:

```plantuml
@startuml
[OfflineAuthenticatedShell\nidentity from grocerun:auth-identity] as Offline
[AuthProvider context\nuseAuth() with isAuthenticated: true] as Context
[AuthenticatedShell\n+ AccountQueryCache + OutboxProvider] as Shell
Offline --> Context : supplies auth value
Context --> Shell : cached reads + queued edits
@enduml
```

`OfflineAuthenticatedShell` (`apps/web/src/core/auth/OfflineAuthenticatedShell.tsx:20-49`)
constructs the same `UseAuthState` shape from `DurableAuthIdentity`. It never
imports or calls `useOidc()`, because the OIDC runtime may never settle offline.

### Online handoff (`LiveRoot`)

On `window` `online`, `LiveRoot` does **not** unmount the offline shell
immediately (`__root.tsx:148-172`):

1. it awaits `refreshAccessToken()`;
2. on success it sets `useOfflineShell(false)`, so the live OIDC gate takes over
   with a usable token before the `OutboxProvider` flush runs;
3. on failure it performs one clean reload, because `bootstrapOidc()` never
   settled during the offline cold boot and cannot be initialized in place.

This coordination prevents an uncoordinated unmount mid-flush and avoids mounting
`OidcInitializationGate` over a never-initialized OIDC runtime
(`code-review.md` M-5).

### Token access during live session

`getAccessToken()` (`apps/web/src/core/auth/session.ts:104-120`) resolves in this
order: test token → live OIDC token (and caches it) → fresh cached token. The
write path (`writeCachedAuth()`) always refreshes the durable identity before
checking token freshness (`token-cache.ts:141-162`), so the identity survives a
token that is expired, malformed, or nearly expired.

### Token refresh on 401

```plantuml
@startuml
participant "API client" as API
participant "session.ts" as Session
participant "oidc-spa" as OIDC
participant "token-cache.ts" as Cache
API->API: fetch → 401
API->API: accessToken || hasDurableIdentity()?
API->Session: refreshAccessToken()
Session->OIDC: renewTokens()
alt refresh succeeds
OIDC-->Session: new token
Session->Cache: writeCachedAuth()
Session-->API: token
API->API: retry request
else refresh fails and online
Session-->API: null
API->Session: invalidateSession()
API-->API: throw ApiError('Session expired', 401)
else refresh fails but offline
Session-->API: null
API-->API: throw without invalidating identity
end
@enduml
```

The guard at `apps/web/src/core/lib/api.ts:80-92` is the key offline-tolerance
rule: a 401 triggers a refresh when either an in-memory token exists or a durable
identity exists, and `invalidateSession()` runs only when the browser is online.
An offline cold boot can therefore keep cached reads and queued edits while the
token is expired, then mint a token on reconnect.

### Logout flow

```plantuml
@startuml
participant "UI / useAuth().logout" as Consumer
participant "session.ts" as Session
participant "token-cache.ts" as Cache
participant "oidc-spa" as OIDC
participant "Next page load" as Page
Consumer->Session: logout()
Session->Cache: beginAuthLogout()
Cache->Cache: clearCachedAuth() + clearDurableIdentity()
Cache->Cache: setItem(grocerun:auth-logout-in-progress, Date.now())
Note over Cache: 30-second re-seed block starts
Note over Page: writeCachedAuth() during the block → no-op
Page->Cache: writeCachedAuth({ accessToken, user })
Cache->Cache: hasRecentLogoutInProgress() → true
Note over Cache: Token and identity are NOT cached.
@enduml
```

`beginAuthLogout()` clears both the token and the durable identity
(`token-cache.ts:128-135`). This is the only offline path that may remove the
identity; a 401 while offline deliberately preserves it.

### Logout with pending edits

`SettingsForm` reads `pendingCount` from the outbox. When it is greater than zero,
tapping **Log Out** opens a confirmation dialog explaining that unsynced changes
will be discarded (`apps/web/src/components/settings-form.tsx:166-210`). On
confirm (or immediately when nothing is pending) it clears the engine and all
local data, then calls auth logout (`settings-form.tsx:89-99`).

## Layer Boundaries

```plantuml
@startuml
package "Web Client (browser)" {
package "UI Layer" as UI {
[__root.tsx\nLiveRoot / OidcInitializationGate\nAuthenticatedShell] as Root
[guard.ts\nrequireAuth()] as Guards
[React hooks / components\nuseAuth() via @/core/auth] as Hooks
}
package "Auth Core" as AuthCore {
[index.ts\npublic auth barrel] as Facade
[auth-context.tsx\nuseAuth() context] as Context
[use-auth.ts\nuseLiveAuth() (sole useOidc consumer)] as UseAuth
[OfflineAuthenticatedShell.tsx\noffline auth provider] as OfflineShell
[oidc.ts\nbootstrapOidc / getOidc\nOidcInitializationGate] as OIDC
[session.ts\ngetAccessToken / refreshAccessToken\nisAuthenticated / logout / hasDurableIdentity] as Session
[token-cache.ts\ndurable identity + token cache\nfreshness + logout guards] as TokenCache
}
package "Browser Storage" as BrowserStorage {
[localStorage\ngrocerun:auth-identity\ngrocerun:auth-token-cache\ngrocerun:auth-fallback\ngrocerun:auth-logout-in-progress] as LS
[sessionStorage\n__grocerun_test_token__] as SS
}
package "Token Consumers" as Consumers {
[api.ts\nBearer header + 401 refresh guard] as APIClient
[Outbox transport\nIdempotency-Key requests] as Outbox
}
Root --> OIDC
Root --> OfflineShell
Hooks --> Context
Facade --> Context
Facade --> UseAuth
Facade --> Session
Facade --> Guards
UseAuth --> OIDC
UseAuth --> Session
UseAuth --> TokenCache
OfflineShell --> Context
OfflineShell --> Session
Session --> TokenCache
Session --> OIDC
TokenCache --> LS
Guards --> Session
Guards --> TokenCache
APIClient --> Session
Outbox --> Session
}
package "External" {
[OIDC Provider\n(Google or standard PKCE)] as Google
[NestJS API\n(out of scope)] as Server_API
}
OIDC --> Google : full-page redirect (prompt=none)
APIClient --> Server_API : Bearer JWT
@enduml
```

### Boundary rules

1. **Single consumer-facing auth facade (`@/core/auth`)**: React components call
   `useAuth()` from `auth-context.tsx`; imperative code (`api.ts`, `guard.ts`,
   `session.ts`) calls the session API. `use-auth.ts` is the sole React consumer
   of `useOidc()`, and `index.ts` deliberately does not re-export `useOidc`.
2. **`useAuth()` is context-backed**: `auth-context.tsx:41-47` reads the nearest
   provider. The live provider (`LiveAuthGate`) supplies OIDC state;
   `OfflineAuthenticatedShell` supplies durable identity. Components never branch
   on which provider mounted them.
3. **OIDC owns the live session; token-cache owns the fallback**. `oidc-spa`
   manages the provider session in memory. The token cache never initiates login,
   refreshes tokens, or triggers logout.
4. **Identity outlives the token**. `clearCachedAuth()` removes only
   `grocerun:auth-token-cache`; `clearDurableIdentity()` removes only
   `grocerun:auth-identity` (`token-cache.ts:51-57`). Only logout, online 401
   invalidation, or an account switch removes identity.
5. **Route guards are dual-source**. `requireAuth()` checks `isAuthenticated()`,
   then offline durable identity, then live OIDC
   (`apps/web/src/core/auth/guard.ts:20-32`).
6. **Test mode bypasses all of the above**. When
   `sessionStorage.__grocerun_test_token__` is set, `bootstrapOidc` receives
   `implementation: "mock"` and `TestShell` is used instead of `LiveRoot`
   (`__root.tsx:65-86,205-237`).

## Key Types and Objects

### `CachedAuth` (`apps/web/src/core/auth/token-cache.ts:8-12`)

```typescript
type CachedAuth = {
  accessToken: string
  user: CachedAuthUser
  expiresAt: number    // JWT exp * 1000 (ms since epoch)
}
```

### `CachedAuthUser` (`token-cache.ts:1-6`)

```typescript
type CachedAuthUser = {
  sub: string
  name?: string
  email?: string
  picture?: string
}
```

### `DurableAuthIdentity` (`token-cache.ts:14-17`)

```typescript
export type DurableAuthIdentity = CachedAuthUser & {
  /** Epoch ms when the identity was last observed in a live OIDC session. */
  cachedAt: number
}
```

### `AppAuthUser` (`session.ts:29-34`)

```typescript
export type AppAuthUser = {
  sub: string
  name?: string
  email?: string
  picture?: string
}
```

### `localStorage` keys

| Key | Value | Set by | Description |
|-----|-------|--------|-------------|
| `grocerun:auth-identity` | `DurableAuthIdentity` JSON | `writeDurableIdentity()` | Survives token expiry; offline boot identity |
| `grocerun:auth-token-cache` | `{ accessToken, user, expiresAt }` | `writeCachedAuth()` | Fresh short-lived fallback token |
| `grocerun:auth-fallback` | `"true"` | `markAuthFallbackAvailable()` | One-shot flag consumed by `consumeAuthFallbackFlag()` |
| `grocerun:auth-logout-in-progress` | `String(Date.now())` | `beginAuthLogout()` | Blocks re-seeding for 30 s |

### Session facade API (`apps/web/src/core/auth/session.ts`)

| Function | Returns | Behaviour |
|----------|---------|-----------|
| `isAuthenticated()` | `boolean` | Test token present OR `readCachedAuth() !== null` |
| `getAccessToken()` | `Promise<string \| null>` | Test token → live OIDC token (and caches) → fresh cached token |
| `refreshAccessToken()` | `Promise<string \| null>` | Test token → `oidc.renewTokens()` + re-cache → `null` |
| `getAccountKey()` | `string \| null` | Test token `sub` → cached user `sub` → durable identity `sub` (`session.ts:153-171`) |
| `hasDurableIdentity()` | `boolean` | Re-exported from `token-cache.ts:91-93` (`session.ts:173`) |
| `persistLiveSession()` | `Promise<void>` | Snapshots the live OIDC session to the cache |
| `logout()` | `void` | Emits `'logout'`, clears token + identity, sets the 30 s block |
| `invalidateSession()` | `void` | Clears token + identity, emits `'invalidated'` (online 401 only) |
| `onSessionChange(fn)` | `() => void` | Subscribes to `'logout'` / `'invalidated'` |

### Token cache functions (`apps/web/src/core/auth/token-cache.ts`)

| Function | Returns | Behaviour |
|----------|---------|-----------|
| `decodeJwtPayload(token)` | `Record \| null` | Decodes the JWT body; `null` on malformed input |
| `getTokenExpiresAt(token)` | `number \| null` | `exp * 1000` |
| `isTokenFresh(expiresAt)` | `boolean` | `expiresAt > Date.now() + 60_000` |
| `hasRecentLogoutInProgress()` | `boolean` | Checks the 30 s window since the logout marker |
| `beginAuthLogout()` | `void` | Clears token + identity, removes fallback flag, writes the marker |
| `writeCachedAuth(params)` | `void` | Writes identity, then caches the token only when fresh |
| `readCachedAuth()` | `CachedAuth \| null` | Validates shape + freshness; clears the token key on failure |
| `readDurableIdentity()` | `DurableAuthIdentity \| null` | Validates `sub` and optional profile fields |
| `consumeAuthFallbackFlag()` | `boolean` | One-shot read of `grocerun:auth-fallback` |

### Route guard (`apps/web/src/core/auth/guard.ts:20-32`)

```typescript
export async function requireAuth(): Promise<void> {
  if (isAuthenticated()) return
  if (isBrowserOffline() && hasDurableIdentity()) return

  try {
    const oidc = await getOidc()
    if (oidc.isUserLoggedIn) return
  } catch { /* fall through to redirect */ }

  throw redirect({ to: '/login' })
}
```

### Bootstrap configuration (`__root.tsx:68-86`)

```typescript
// Real mode (resolveOidcConfig adds Google-only __unsafe_* flags only for Google issuers)
{
  ...bootstrapConfig,
  sessionRestorationMethod: "full page redirect",
  BASE_URL: import.meta.env.BASE_URL,
  scopes: ["profile", "email"],
}

// Test mode
{
  implementation: "mock",
  isUserInitiallyLoggedIn: true,
  BASE_URL: import.meta.env.BASE_URL,
  decodedIdToken_mock: { sub: 'test-playwright-user', ... },
}
```

## Failure Modes

### Session restoration failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Full-page redirect fails (mobile / 3PC) | Live OIDC session unavailable | `useLiveAuth()` restores the user from the cached token; OIDC retries on the next load. | `use-auth.ts:27-69` |
| Offline cold boot with expired JWT | `navigator.onLine === false` + durable identity | `LiveRoot` mounts `OfflineAuthenticatedShell`; cached reads and queued edits work; no redirect to `/login`. | `__root.tsx:140-180`, `guard.ts:20-32` |
| Online handoff refresh fails | `refreshAccessToken()` returns `null` | One clean reload so `bootstrapOidc()` initializes with a network connection instead of racing an unmount. | `__root.tsx:148-172` |
| No live session, no fresh token, no identity | `requireAuth()` false | Redirect to `/login`. | `guard.ts` |

### Token cache failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Cached token expired | `isTokenFresh()` false | `readCachedAuth()` clears only the token key and returns `null`; durable identity remains. | `token-cache.ts:179-181` |
| Cached token malformed | Shape validation fails | Token key cleared; identity remains. | `token-cache.ts:170-178` |
| `localStorage` unavailable | `try/catch` around every call | Reads return `null`; the app falls back to live OIDC only. | `token-cache.ts` |
| JWT body unparseable | `decodeJwtPayload()` returns `null` | Identity is still written; the token is not cached. | `token-cache.ts:144-152` |
| Token nearly expired (≤60 s) | `isTokenFresh()` false | Token key cleared; identity remains. | `token-cache.ts:148-152` |

### Logout race conditions

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| New login after logout within 30 s | `hasRecentLogoutInProgress()` true | `writeCachedAuth()` returns immediately; the old session cannot re-seed the cache. | `token-cache.ts:109-126,141-142` |
| Logout marker stale (>30 s) | Timestamp check | Marker removed; normal caching resumes. | `token-cache.ts:118-121` |
| Concurrent tabs — one logs out | Shared `localStorage` marker | Both tabs see the marker and block re-seeding. | `token-cache.ts:109-139` |

### Token refresh and API failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| `oidc.renewTokens()` fails (network) | Promise rejection | `refreshAccessToken()` logs and returns `null`. | `session.ts:126-143` |
| 401 while offline with durable identity | `accessToken || hasDurableIdentity()` | Refresh is attempted; failure does **not** invalidate identity offline. | `api.ts:80-92` |
| 401 while online and refresh fails | `navigator.onLine !== false` | `invalidateSession()` clears token + identity and emits `'invalidated'`. | `api.ts:85-91` |
| Retried request returns 401 | Second status check | `invalidateSession()` then `ApiError(401)`. | `api.ts:100-103` |

### Configuration failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Missing `clientId` / `clientSecret` | Config values undefined | `oidc-spa` fails to initialise; user sees `PageLoading`. | `__root.tsx:53-86` |
| `BASE_URL` misconfigured | Redirect URL mismatch | Restoration never completes; cached token/identity still allow the app to load. | `__root.tsx:83` |
| Test token removed between check and bootstrap | `isTestMode` snapshot at module load | Test shell uses the mock identity; acceptable for tests. | `__root.tsx:40-41,65-79` |

## Tests and Verification Hooks

| # | Test | Scope | Status |
|---|---|---|---|
| 1 | `writeCachedAuth` and `readCachedAuth` store/read fresh tokens and reject expired/malformed ones | Unit — `token-cache.test.ts` | Written |
| 2 | Durable identity survives token expiry and is cleared only on logout/invalidation | Unit — `token-cache.test.ts` | Written |
| 3 | `beginAuthLogout` blocks re-seeding during the 30 s window | Unit — `token-cache.test.ts` | Written |
| 4 | `resolveOidcConfig` Google vs standard PKCE handling | Unit — `oidc-config.test.ts` | Written |
| 5 | `getAccessToken`, `refreshAccessToken`, `isAuthenticated`, `logout`, `getAccountKey` | Unit — `session.test.ts` | Written |
| 6 | `requireAuth` allows cached/live/offline-durable auth and redirects otherwise | Unit — `guard.test.ts` | Written |
| 7 | `OfflineAuthenticatedShell` supplies auth without `useOidc()` and has no uncoordinated online unmount | Unit — `OfflineAuthenticatedShell.test.tsx` | Written |
| 8 | `api.ts` refreshes on 401 with durable identity and does not invalidate offline | Unit — `api.test.ts` | Written |
| 9 | Offline cold boot, reconnect, and account isolation | E2E — `offline-outbox.spec.ts`, `account-switch.spec.ts` | Written |

### Running tests

```bash
npx vitest run apps/web/src/core/auth/__tests__/
npx vitest run apps/web/src/core/lib/__tests__/api.test.ts
npm test -w apps/web
npx playwright test apps/e2e/tests/account-switch.spec.ts
```

### Verification hooks

1. **Fallback flag**: `localStorage.getItem('grocerun:auth-fallback')`.
2. **Durable identity**: `localStorage.getItem('grocerun:auth-identity')` shows the
   cached `sub` and profile fields.
3. **Logout marker**: `localStorage.getItem('grocerun:auth-logout-in-progress')`.
4. **OIDC auth state**: `localStorage` keys matching `oidc-spa:auth-state:*`.
5. **`window.__GROCERUN_CONFIG__`**: Docker supplies OIDC credentials at runtime.
6. **E2E test hook**: `sessionStorage.__grocerun_test_token__`.

## Related Docs

- `apps/web/src/core/auth/index.ts` — Public auth barrel.
- `apps/web/src/core/auth/auth-context.tsx` — Context-backed `useAuth()`.
- `apps/web/src/core/auth/use-auth.ts` — Live OIDC-backed `useLiveAuth()` (sole
  React consumer of `useOidc()`).
- `apps/web/src/core/auth/OfflineAuthenticatedShell.tsx` — Durable-identity auth
  provider for offline cold boot.
- `apps/web/src/core/auth/session.ts` — Imperative session API.
- `apps/web/src/core/auth/token-cache.ts` — Durable identity + token cache.
- `apps/web/src/core/auth/guard.ts` — `requireAuth()`.
- `apps/web/src/routes/__root.tsx` — Bootstrap, `LiveRoot`, gates, and the
  per-account query cache/outbox providers.
- [`outbox-and-query-sync.md`](./outbox-and-query-sync.md) — Outbox flush on
  reconnect.
- [`offline-persistence.md`](./offline-persistence.md) — Storage layout and PWA
  shell.
- [oidc-spa documentation](https://github.com/garronej/oidc-spa) — OIDC client
  library API.
