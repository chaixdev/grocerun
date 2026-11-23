# Auth Restoration and Token Cache Fallback

## Purpose

Grocerun authenticates users via Google OIDC using `oidc-spa`. After the initial
login, every subsequent page load triggers a session restoration attempt — a full-page
redirect through Google's `prompt=none` flow in a hidden iframe that restores the
OIDC session without user interaction. On mobile devices, this redirect can fail
silently (network conditions, third-party cookie restrictions, or interrupted
redirect cycles).

The token cache fallback fills the gap between a failed session restoration and the
next successful retry. It persists the current access token (a Google ID token used
as a Bearer token) to `localStorage` so that API requests can proceed with the cached
token while `oidc-spa` continues retrying session restoration in the background.

This document describes the three-tier auth model — live OIDC session, cached token
fallback, and the logout guard — and the timing rules that prevent race conditions
between login, logout, and token refresh.

## Scope and Non-Goals

### In scope

- The `bootstrapOidc` configuration: Google OIDC issuer, `sessionRestorationMethod:
  "full page redirect"`, `__unsafe_useIdTokenAsAccessToken: true`.
- The `OidcInitializationGate` and test-mode mock OIDC bootstrap.
- The `@/core/auth` facade (`index.ts`): `useAuth()` (`use-auth.ts`) as the sole
  React consumer of `useOidc()`, and `session.ts` as the imperative API wrapping
  `getOidc()` and token-cache read/write.
- The `token-cache.ts` implementation: `localStorage` keys, freshness checks,
  fallback flag, and the 30-second logout re-seed block.
- The route guard (`guard.ts`, `requireAuth()`) that combines live session +
  cached token checks.
- The `AuthenticatedShell` logic using `useAuth()` in `__root.tsx`.

### Out of scope / non-goals

- **OIDC protocol internals**: How `oidc-spa` negotiates the redirect is assumed
  knowledge. See [oidc-spa documentation](https://github.com/garronej/oidc-spa).
- **Backend token validation**: The server decodes and verifies the JWT on every
  request. That logic lives in `apps/server/src/shared/auth-guard.ts` and is not
  covered here.
- **Sync handler token refresh**: The RxDB sync layer calls
  `refreshAccessToken()` on 401 responses. That flow is documented in
  [`wiki/technical-design/rxdb-sync-protocol.md`](./rxdb-sync-protocol.md).
- **E2E test token setup**: Playwright injects `sessionStorage.__grocerun_test_token__`
  via `page.addInitScript()`. That is a testing concern, not part of the auth
  restoration mechanism.

## Auth State Model

```mermaid
stateDiagram-v2
    state "Uninitialized" as UNINIT
    state "OIDC Bootstrapping" as BOOT
    state "Live Session" as LIVE
    state "Cached Fallback" as CACHED
    state "Logout Block" as LOGOUT

    [*] --> UNINIT : page load
    UNINIT --> BOOT : bootstrapOidc()

    BOOT --> LIVE : OIDC session restored<br/>(full-page redirect succeeded)
    BOOT --> CACHED : OIDC restoration failed<br/>& fallback flag consumed<br/>& cached token exists
    BOOT --> BOOT : fallback retry<br/>(shouldRetry = true)

    LIVE --> LIVE : getAccessToken()<br/>→ writeCachedAuth()
    LIVE --> LOGOUT : logout()
    LIVE --> CACHED : page reload + OIDC<br/>restoration failed +<br/>cached token available

    CACHED --> LIVE : next successful OIDC<br/>session restoration
    CACHED --> CACHED : readCachedAuth()<br/>returns cached token
    CACHED --> [*] : cached token expired<br/>& no OIDC session<br/>& no retry

    LOGOUT --> [*] : 30s block expires
    LOGOUT --> LOGOUT : writeCachedAuth() blocked<br/>(hasRecentLogoutInProgress)
```

### State definitions

| State | Meaning | Duration |
|-------|---------|----------|
| **Uninitialized** | Page loaded, no OIDC state exists. | Single event → `bootstrapOidc()` |
| **OIDC Bootstrapping** | `OidcInitializationGate` is showing `PageLoading` while `oidc-spa` attempts session restoration via full-page redirect. | Until success or failure + fallback |
| **Live Session** | `oidc.isUserLoggedIn === true`. Token is in memory. `getAccessToken()` returns immediately. | Until logout, token expiry (silent refresh), or page navigation |
| **Cached Fallback** | OIDC restoration failed, but `readCachedAuth()` returned a valid token from `localStorage`. API requests use `getCachedAccessToken()`. | Until OIDC restoration succeeds or cached token expires |
| **Logout Block** | `beginAuthLogout()` called. `localStorage` cleared. `writeCachedAuth()` returns immediately for 30 seconds. | 30 seconds from `beginAuthLogout()` call |

### Transition rules summary

| From | To | Trigger | Key guard |
|------|----|---------|-----------|
| `UNINIT` | `BOOT` | `bootstrapOidc()` called in `__root.tsx` | None |
| `BOOT` | `LIVE` | `oidc-spa` completes full-page redirect successfully | `oidc.isUserLoggedIn === true` |
| `BOOT` | `CACHED` | Restoration failed; `readCachedAuth()` returns non-null | `isAuthenticated()` |
| `LIVE` | `CACHED` | Page reload → OIDC restoration fails; cached token exists from previous `persistLiveSession()` | Same as `BOOT → CACHED` |
| `LIVE` | `LOGOUT` | `logout()` → `beginAuthLogout()` | User-initiated logout |
| `CACHED` | `LIVE` | Next page reload → OIDC restoration succeeds | `oidc.isUserLoggedIn === true` |
| `CACHED` | `[*]` | Cached token expired → `readCachedAuth()` returns `null`; no OIDC session | `expiresAt <= Date.now() + 60_000` |
| `LOGOUT` | `[*]` | 30-second re-seed block expires | `Date.now() - startedAt > AUTH_LOGOUT_RESEED_BLOCK_MS` |

## Call Sequence

### Session restoration on page load

```mermaid
sequenceDiagram
    participant Page as Page Load
    participant Root as __root.tsx
    participant OIDC as oidc-spa
    participant Cache as token-cache.ts
    participant Google as Google OIDC

    Page->>Root: window loads
    Root->>Root: bootstrapOidc({<br/>  sessionRestorationMethod: "full page redirect",<br/>  implementation: "real"<br/>})

    alt Test mode detected
        Root->>OIDC: bootstrapOidc({<br/>  implementation: "mock",<br/>  isUserInitiallyLoggedIn: true<br/>})
        Note over OIDC: Returns mock OIDC utilities<br/>No network calls to Google
        Root->>Root: Render TestShell (bypasses OidcInitializationGate)
    else Real mode
        Root->>Root: OidcInitializationGate renders<br/>with PageLoading fallback
        OIDC->>Google: Full-page redirect (prompt=none) in hidden iframe

        alt Restoration succeeds
            Google-->>OIDC: Session restored
            OIDC-->>Root: useAuth() sees isUserLoggedIn = true
            Root->>Cache: markAuthFallbackAvailable()
            Root->>Root: persistLiveSession()<br/>→ writeCachedAuth()
            Root->>Root: Render AuthenticatedShell
        else Restoration fails (mobile / 3PC / network)
            Google-->>OIDC: Redirect failed
            OIDC-->>Root: useAuth() sees isUserLoggedIn = false
            alt Cached token exists
                Cache-->>Root: readCachedAuth() / getCachedUser() → cached user
                Root->>Root: Render AuthenticatedShell with cachedUser
                Note over Root: API calls use cached token<br/>OIDC will retry on next load
            else No cached token
                Cache-->>Root: getCachedUser() → null
                Root->>Root: Render AuthenticatedShell (isAuthenticated = false)
                Note over Root: Route guard requireAuth() redirects to /login
            end
        end
    end
```

### Token access during live session

```mermaid
sequenceDiagram
    participant Consumer as Any consumer<br/>(React hook / sync handler)
    participant Session as session.ts
    participant OIDC as oidc-spa
    participant Cache as token-cache.ts

    Consumer->>Session: getAccessToken()
    Session->>OIDC: await getOidc()

    alt oidc.isUserLoggedIn
        OIDC-->>Session: getAccessToken() → token string
        Session->>Cache: writeCachedAuth({ accessToken, user })
        Note over Cache: Decodes JWT exp<br/>Checks freshness >60s<br/>Checks hasRecentLogoutInProgress()
        Cache-->>Session: (token cached or skipped)
        Session-->>Consumer: token (live)
    else not logged in
        Session->>Cache: getCachedAccessToken()
        Cache-->>Session: token (from localStorage) or null
        Session-->>Consumer: token or null
    end
```

### Token refresh on 401

```mermaid
sequenceDiagram
    participant Consumer as Sync handler / API client
    participant Session as session.ts
    participant OIDC as oidc-spa
    participant Cache as token-cache.ts

    Consumer->>Session: refreshAccessToken()
    Session->>OIDC: await getOidc()

    alt oidc.isUserLoggedIn
        Session->>OIDC: oidc.renewTokens()
        OIDC-->>Session: tokens refreshed
        Session->>OIDC: oidc.getAccessToken() → new token
        Session->>Cache: writeCachedAuth({ accessToken, user })
        Session-->>Consumer: new token
    else not logged in
        Session-->>Consumer: null
    end
```

### Logout flow

```mermaid
sequenceDiagram
    participant Consumer as UI / useAuth().logout
    participant Session as session.ts
    participant Cache as token-cache.ts
    participant OIDC as oidc-spa
    participant Page as Next page load

    Consumer->>Session: logout()
    Session->>Cache: beginAuthLogout()
    Cache->>Cache: clearCachedAuth()<br/>removeItem(AUTH_FALLBACK_KEY)
    Cache->>Cache: setItem(AUTH_LOGOUT_IN_PROGRESS_KEY,<br/>  Date.now())
    Note over Cache: 30-second timer starts

    Note over Page: Any writeCachedAuth() call<br/>during next 30s → no-op

    Page->>Cache: writeCachedAuth({ accessToken, user })
    Cache->>Cache: hasRecentLogoutInProgress() → true
    Note over Cache: Token NOT cached.<br/>Prevents old session from<br/>overwriting new login state.

    Note over Page: After 30s, marker is removed<br/>on next writeCachedAuth() call<br/>(clearAuthLogoutMarker())
```

## Layer Boundaries

```mermaid
graph TB
    subgraph Client["Web Client (browser)"]
        subgraph UI["UI Layer"]
            Root["__root.tsx<br/>bootstrapOidc + OidcInitializationGate<br/>+ AuthenticatedShell"]
            Guards["guard.ts<br/>requireAuth()"]
            Hooks["React hooks / components<br/>useAuth() via @/core/auth only"]
        end

        subgraph AuthCore["Auth Core"]
            Facade["index.ts<br/>public auth barrel"]
            UseAuth["use-auth.ts<br/>useAuth() (sole useOidc consumer)"]
            OIDC["oidc.ts<br/>bootstrapOidc / getOidc<br/>OidcInitializationGate"]
            Session["session.ts<br/>getAccessToken / refreshAccessToken<br/>isAuthenticated / logout"]
            TokenCache["token-cache.ts<br/>localStorage read/write<br/>freshness + logout guards"]
        end

        subgraph Storage["Browser Storage"]
            LS["localStorage<br/>grocerun:auth-token-cache<br/>grocerun:auth-fallback<br/>grocerun:auth-logout-in-progress"]
            SS["sessionStorage<br/>__grocerun_test_token__<br/>(test mode only)"]
        end

        subgraph Consumers["Token Consumers"]
            APIClient["api.ts<br/>Bearer header"]
            Sync["RxDB sync handlers<br/>pull / push"]
        end

        UI --> Facade
        Facade --> UseAuth
        Facade --> Session
        Facade --> Guards
        UseAuth --> OIDC
        UseAuth --> Session
        UseAuth --> TokenCache
        Session --> TokenCache
        Session --> OIDC
        TokenCache --> LS
        Guards --> Session
        Guards --> OIDC
        Consumers --> Facade
    end

    subgraph External["External"]
        Google["Google OIDC<br/>accounts.google.com"]
    end

    OIDC -- "full-page redirect (prompt=none)" --> Google
    APIClient -- "Bearer JWT" --> Server_API["NestJS API<br/>(out of scope)"]
    Sync -- "Bearer JWT" --> Server_API
```

### Boundary rules

1. **Single consumer-facing auth facade (`@/core/auth`)**: React components call
   `useAuth()` (`use-auth.ts`) and imperative code (`api.ts`, `database.ts`,
   `guard.ts`) calls `session.ts` — never `useOidc()` directly. `use-auth.ts`
   is the sole React consumer of `useOidc()`, and `index.ts` deliberately does
   not re-export `useOidc`.

2. **OIDC owns the live session; token-cache owns the fallback**. `oidc-spa` manages
   the Google OIDC session in memory. The token-cache is purely a bounded fallback
   — it never initiates login, never refreshes tokens, and never triggers logout.

3. **Session facade never exposes cache internals**. Consumers receive `string | null`
   from `getAccessToken()` and have no knowledge of `localStorage`, fallback flags,
   or logout blocks.

4. **Route guards are dual-source**. `requireAuth()` checks `isAuthenticated()`
   (test token or fresh `readCachedAuth()`), and falls back to `getOidc()`
   (`oidc.isUserLoggedIn`) for the fresh post-login window before
   `persistLiveSession()` writes the cache.

5. **Test mode bypasses all of the above**. When `sessionStorage.__grocerun_test_token__`
   is set, `bootstrapOidc` receives `implementation: "mock"` and
   `isUserInitiallyLoggedIn: true`. The `OidcInitializationGate` is not rendered;
   `TestShell` is used instead.

## Key Types and Objects

### `CachedAuth` (`apps/web/src/core/auth/token-cache.ts:8-12`)

```typescript
type CachedAuth = {
  accessToken: string
  user: CachedAuthUser
  expiresAt: number    // JWT exp * 1000 (ms since epoch)
}
```

### `CachedAuthUser` (`apps/web/src/core/auth/token-cache.ts:1-6`)

```typescript
type CachedAuthUser = {
  sub: string
  name?: string
  email?: string
  picture?: string
}
```

### `AppAuthUser` (`apps/web/src/core/auth/session.ts:11-16`)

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
| `grocerun:auth-token-cache` | JSON: `{ accessToken, user, expiresAt }` | `writeCachedAuth()` | Bounded fallback token |
| `grocerun:auth-fallback` | `"true"` | `markAuthFallbackAvailable()` | One-shot flag; consumed by `consumeAuthFallbackFlag()` |
| `grocerun:auth-logout-in-progress` | `String(Date.now())` (timestamp ms) | `beginAuthLogout()` | Blocks cache writes for 30s |

### Session facade API (`apps/web/src/core/auth/session.ts`)

| Function | Returns | Behaviour |
|----------|---------|-----------|
| `isAuthenticated()` | `boolean` | Sync check: test token present OR `readCachedAuth() !== null` |
| `getAccessToken()` | `Promise<string \| null>` | Test token → live OIDC token (and caches) → `getCachedAccessToken()` |
| `refreshAccessToken()` | `Promise<string \| null>` | Test token → `oidc.renewTokens()` + re-cache → `null` if not logged in |
| `getAccountKey()` | `string \| null` | Current user's OIDC `sub` claim from test token or cached user |
| `persistLiveSession()` | `Promise<void>` | Snapshots current live OIDC session to `localStorage` cache |
| `logout()` | `void` | Emits `'logout'` event + `beginAuthLogout()` (clears cache, sets 30s block) |
| `invalidateSession()` | `void` | `clearCachedAuth()` + emits `'invalidated'` event (used on 401/expiry) |
| `onSessionChange(fn)` | `() => void` | Subscribes to `'logout'` / `'invalidated'` session lifecycle events |

### Token cache internal functions (`apps/web/src/core/auth/token-cache.ts`)

| Function | Returns | Behaviour |
|----------|---------|-----------|
| `decodeJwtPayload(token)` | `Record \| null` | Decodes JWT base64 body; returns `null` on malformed input |
| `getTokenExpiresAt(token)` | `number \| null` | Extracts `exp * 1000` from decoded payload |
| `isFresh(expiresAt)` | `boolean` | `expiresAt > Date.now() + 60_000` |
| `hasRecentLogoutInProgress()` | `boolean` | Checks 30s window since logout marker |
| `beginAuthLogout()` | `void` | Clears cache, removes fallback flag, writes logout marker |
| `writeCachedAuth(params)` | `void` | Guards: logout block → return; not fresh → clear else write |
| `readCachedAuth()` | `CachedAuth \| null` | Validates shape + freshness; clears cache on failure |
| `consumeAuthFallbackFlag()` | `boolean` | One-shot read of `grocerun:auth-fallback` |

### Route guard (`apps/web/src/core/auth/guard.ts`)

```typescript
export async function requireAuth(): Promise<void> {
  if (isAuthenticated()) return
  try {
    const oidc = await getOidc()
    if (oidc.isUserLoggedIn) return
  } catch { /* fall through to redirect */ }

  throw redirect({ to: '/login' })
}
```

### Bootstrap configuration (`apps/web/src/routes/__root.tsx:35-57`)

```typescript
// Real mode config
{
  implementation: "real",
  issuerUri: "https://accounts.google.com",
  clientId: oidcConfig.clientId,
  __unsafe_clientSecret: oidcConfig.clientSecret,
  __unsafe_useIdTokenAsAccessToken: true,
  sessionRestorationMethod: "full page redirect",
  BASE_URL: import.meta.env.BASE_URL,
  scopes: ["profile", "email"],
}

// Test mode config
{
  implementation: "mock",
  isUserInitiallyLoggedIn: true,
  BASE_URL: import.meta.env.BASE_URL,
  decodedIdToken_mock: {
    sub: 'test-playwright-user',
    name: 'Playwright Test User',
    email: 'test@playwright.dev',
  },
}
```

## Failure Modes

### Session restoration failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Full-page redirect fails (mobile / 3PC) | `oidc.isUserLoggedIn === false` after bootstrap | `consumeAuthFallbackFlag()` → if true and cached token exists → render with cached user. If no cached token → `shouldRetry = true` → `PageLoading` (retry on next load). | `__root.tsx:124-135` |
| Fallback flag already consumed (previous load) | `consumeAuthFallbackFlag()` returns `false` | `shouldRetry = false`. Render `AuthenticatedShell` with `null` user. Route guards redirect to `/login`. | `__root.tsx:132` |
| Fallback flag consumed but no cached token | `readCachedAuth()` returns `null` | `shouldRetry = true` → `PageLoading` render. Next page load triggers full retry. | `__root.tsx:131, 160-162` |
| OIDC state shows "explicitly logged out" | `getOidcSpaAuthState()` includes `'explicitly logged out'` | `shouldRetry = false`. No retry. No fallback. User must re-authenticate. | `__root.tsx:128-129` |

### Token cache failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Cached token expired | `isFresh(expiresAt)` returns `false` | `readCachedAuth()` clears cache and returns `null`. `getCachedAccessToken()` returns null. | `token-cache.ts:121-124` |
| Cached token malformed (missing fields) | Shape validation fails | `readCachedAuth()` clears cache and returns `null`. | `token-cache.ts:112-119` |
| `localStorage` unavailable (private browsing) | `try/catch` on all `localStorage` calls | Functions silently no-op. Cache reads return `null`. Auth falls back to live OIDC session only. | Every `localStorage` call in `token-cache.ts` |
| JWT body unparseable | `decodeJwtPayload()` returns `null` | `getTokenExpiresAt()` returns `null`. `writeCachedAuth()` clears cache (no exp to check). | `token-cache.ts:20-28` |
| Token cached but almost expired (≤60s remaining) | `isFresh(expiresAt)` returns `false` | `writeCachedAuth()` clears cache instead of writing. No fallback available for nearly-expired tokens. | `token-cache.ts:92-94` |

### Logout race conditions

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| New login after logout within 30s | `hasRecentLogoutInProgress()` returns `true` | `writeCachedAuth()` returns immediately. The fresh token from the new session is NOT cached. Next page load will attempt OIDC restoration (which should succeed since new session is live). | `token-cache.ts:90` |
| Logout marker stale (>30s) | `Date.now() - startedAt > 30_000` | `hasRecentLogoutInProgress()` removes marker and returns `false`. Normal cache operation resumes. | `token-cache.ts:67-69` |
| Concurrent tabs — one logs out, other tries to cache | `hasRecentLogoutInProgress()` checks shared `localStorage` | Correctly blocks. The logout marker is visible to all tabs. | `token-cache.ts:58-75` |

### Token refresh failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| `oidc.renewTokens()` fails (network) | Promise rejection | `refreshAccessToken()` logs warning and returns `null`. | `session.ts` |
| User not logged in during refresh attempt | `oidc.isUserLoggedIn === false` | `refreshAccessToken()` returns `null`. No cache write occurs. | `session.ts` |
| `getAccessToken()` returns token that fails freshness | `writeCachedAuth()` called after successful `renewTokens()` | Token decoded, `exp` checked. If not fresh, cache is cleared. Very unlikely (newly refreshed token should be fresh). | `session.ts`, `token-cache.ts` |

### Configuration failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Missing `clientId` / `clientSecret` in both `window.__GROCERUN_CONFIG__` and Vite env | `oidcConfig` has `undefined` values | `bootstrapOidc` receives `undefined` client credentials. `oidc-spa` will fail to initialise. User sees infinite `PageLoading`. | `__root.tsx:27-30` |
| `BASE_URL` misconfigured | `oidc-spa` redirect URL doesn't match | Full-page redirect from Google returns to wrong URL. Restoration never completes. Fallback to cached token works if one exists. | `__root.tsx:53` |
| Test mode but no mock token | `isTestMode` checks `sessionStorage.__grocerun_test_token__` | If token was set then removed between check and bootstrap, OIDC bootstraps with mock config but mock user is used. Acceptable for tests. | `__root.tsx:14-16, 32-57` |

## Tests and Verification Hooks

### Test coverage

| # | Test | Scope | Status |
|---|------|-------|--------|
| 1 | `writeCachedAuth` respects logout block (`hasRecentLogoutInProgress`) | Unit — `token-cache.ts` | To be written |
| 2 | `writeCachedAuth` clears cache when token is expired / nearly expired | Unit — `token-cache.ts` | To be written |
| 3 | `writeCachedAuth` writes valid cache entry and clears logout marker | Unit — `token-cache.ts` | To be written |
| 4 | `readCachedAuth` returns parsed value when shape + freshness valid | Unit — `token-cache.ts` | To be written |
| 5 | `readCachedAuth` clears cache and returns null for expired token | Unit — `token-cache.ts` | To be written |
| 6 | `readCachedAuth` clears cache and returns null for malformed entry | Unit — `token-cache.ts` | To be written |
| 7 | `consumeAuthFallbackFlag` is one-shot (returns true once, then false) | Unit — `token-cache.ts` | To be written |
| 8 | `hasRecentLogoutInProgress` respects 30s window | Unit — `token-cache.ts` | To be written |
| 9 | `hasRecentLogoutInProgress` cleans up stale marker after 30s | Unit — `token-cache.ts` | To be written |
| 10 | `getAccessToken` returns live token when logged in, caches it | Unit — `session.ts` | Written |
| 11 | `getAccessToken` falls back to cached token when not logged in | Unit — `session.ts` | Written |
| 12 | `refreshAccessToken` renews and re-caches | Unit — `session.ts` | Written |
| 13 | `isAuthenticated` returns true for test token or fresh cached token | Unit — `session.ts` | Written |
| 14 | `logout` -> `beginAuthLogout` prevents immediate re-cache | Integration — full flow | Written |
| 15 | `requireAuth` allows cached/live auth and redirects to `/login` when unauthenticated | Unit — `guard.ts` | Written |
| 16 | `useAuth` persists live session and reloads on account switch | Unit — `use-auth.ts` | Written |
| 17 | E2E: page load with test token bypasses OIDC entirely | E2E — Playwright | Written (test mode) |

### Running tests

```bash
# Run all auth-related unit tests
npx vitest run apps/web/test/core/auth/

# Run all web tests
npm test -w apps/web

# Run E2E tests (requires `npm run dev`)
npx playwright test apps/e2e/tests/auth-*.spec.ts
```

### Verification hooks

Key debug/observability points:

1. **Token cache logging**: `writeCachedAuth` and `readCachedAuth` log cache
   operations at `debug` level. Set `localStorage.debug = 'grocerun:auth:*'` to
   enable in browser devtools.

2. **Fallback flag inspection**: `localStorage.getItem('grocerun:auth-fallback')` in
   devtools shows whether the fallback flag is set.

3. **Logout marker inspection**: `localStorage.getItem('grocerun:auth-logout-in-progress')`
   shows the timestamp (or absence) of the current logout block.

4. **OIDC auth state**: `localStorage` keys matching `oidc-spa:auth-state:*` contain
   the raw `oidc-spa` session state, including whether the user was "explicitly logged out".

5. **`window.__GROCERUN_CONFIG__`**: In Docker deployments, set this before page
   load to supply OIDC client credentials without Vite build-time env vars.

6. **E2E test hook**: `sessionStorage.__grocerun_test_token__` can be set manually
   in devtools to simulate test mode in production builds (useful for manual
   debugging).

## Related Docs

- `apps/web/src/core/auth/index.ts` — Public auth barrel exporting `useAuth`,
  `requireAuth`, and session helpers (`useOidc` is kept internal).
- `apps/web/src/core/auth/use-auth.ts` — `useAuth()` React hook (sole React
  consumer of `useOidc()`).
- `apps/web/src/core/auth/oidc.ts` — `oidc-spa` utility creation (`bootstrapOidc`,
  `useOidc`, `getOidc`, `OidcInitializationGate`).
- `apps/web/src/core/auth/session.ts` — Imperative auth session API
  (`getAccessToken`, `refreshAccessToken`, `isAuthenticated`, `getAccountKey`,
  `logout`, `invalidateSession`, `onSessionChange`).
- `apps/web/src/core/auth/token-cache.ts` — `localStorage`-based token cache with
  freshness checks, fallback flag, and logout block.
- `apps/web/src/core/auth/guard.ts` — Route guard (`requireAuth()`) that checks
  both cached/test auth and live OIDC session.
- `apps/web/src/routes/__root.tsx` — Bootstrap configuration, `OidcInitializationGate`
  wrapping, `AuthenticatedShell` using `useAuth()`, and test mode detection.
- [`wiki/technical-design/rxdb-sync-protocol.md`](./rxdb-sync-protocol.md) — Sync
  handler token refresh on 401 (calls `refreshAccessToken()`).
- [oidc-spa documentation](https://github.com/garronej/oidc-spa) — Full OIDC client
  library API.
- [Google OIDC documentation](https://developers.google.com/identity/openid-connect/openid-connect) —
  Google's OIDC protocol and `prompt=none` parameter.
