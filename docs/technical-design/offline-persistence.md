# Offline Persistence

## Purpose

Grocerun's web client is a Progressive Web App that keeps working when the
browser loses connectivity. Server reads are served from a persisted TanStack
Query cache, offline-tolerant item edits are queued in a FIFO outbox, and the
app shell itself is precached by a Workbox service worker so an already-signed-in
user can cold-load the app while completely offline.

This document describes the browser storage layout, the PWA app-shell cache,
legacy database cleanup, and the operations that wipe local state. The write
queue mechanics are covered in
[`outbox-and-query-sync.md`](./outbox-and-query-sync.md); foreground invalidation
is covered in [`sse-resync-broadcast.md`](./sse-resync-broadcast.md); offline
auth is covered in [`auth-restoration.md`](./auth-restoration.md).

## Scope and Non-Goals

### In scope

- Account-scoped IndexedDB databases for the query cache and outbox.
- `localStorage` keys used for durable identity and logout guards.
- The Workbox app-shell service worker (`vite-plugin-pwa`) and its runtime
  caching rules.
- Legacy `grocerun-*-v9` RxDB database cleanup on first load.
- Connectivity recovery, queue auto-flush, and the `"N changes pending"` state.
- `"Clear local cache & resync"`, logout wipe, and corrupt-storage recovery.

### Out of scope / non-goals

- **Outbox command model and flush algorithm** — see
  [`outbox-and-query-sync.md`](./outbox-and-query-sync.md).
- **Query key topology and server idempotency** — see
  [`outbox-and-query-sync.md`](./outbox-and-query-sync.md).
- **SSE event contract and server fan-out** — see
  [`sse-resync-broadcast.md`](./sse-resync-broadcast.md).
- **OIDC session restoration and durable identity** — see
  [`auth-restoration.md`](./auth-restoration.md).
- **Migrating un-synced data from pre-pivot RxDB databases** — intentionally not
  attempted; legacy databases are deleted.

## Storage Model

### Account-scoped databases

All user data is scoped to the OIDC `sub` claim (`accountKey`), so User B can
never read or replay User A's data on the same browser profile.

```
Browser
├── IndexedDB
│   ├── grocerun-tq-cache-{accountKey}        (object store: query-cache)
│   │     └── key "cache" → PersistedClient
│   └── grocerun-outbox-{accountKey}-v1       (object store: outbox)
│         └── key "commands" → { version: 1, commands: [...] }
├── localStorage
│   ├── grocerun:auth-identity
│   ├── grocerun:auth-token-cache
│   ├── grocerun:auth-fallback
│   └── grocerun:auth-logout-in-progress
└── Cache Storage (Workbox)
    ├── workbox-precache-*                    (app shell)
    └── grocerun-runtime-config               (/config.js SWR)
```

| Store | Database / key | Owner | Contents |
|---|---|---|---|
| Query cache | `grocerun-tq-cache-{accountKey}`, entry `cache` | `apps/web/src/core/query/persister.ts:17-40` | Dehydrated TanStack Query client |
| Command outbox | `grocerun-outbox-{accountKey}-v1`, entry `commands` | `apps/web/src/core/outbox/store.ts:22-30` | FIFO command array |
| Durable identity | `grocerun:auth-identity` | `apps/web/src/core/auth/token-cache.ts:19-24,55-93` | `{ sub, name?, email?, picture?, cachedAt }` |
| Token cache | `grocerun:auth-token-cache` | `token-cache.ts:141-162` | Short-lived Bearer token |
| App shell | Workbox precache | `apps/web/vite.config.ts:18-49` | Hashed JS/CSS/HTML/icons |
| Runtime config | `grocerun-runtime-config` | `vite.config.ts:33-40` | Docker-injected `/config.js` |

### Query cache

`createAccountPersister()` (`apps/web/src/core/query/persister.ts:60-105`)
persists the TanStack Query client with `idb-keyval`. The cache is:

- **build-busted** — `QUERY_CACHE_BUSTER` is the Vite build time, so a new
  deployment invalidates old entries (`persister.ts:20-21`);
- **age-bounded** — entries older than 30 days are discarded
  (`query-client.ts:16`, `persister.ts:96-99`);
- **mutation-free** — `shouldDehydrateMutation()` returns `false`, because the
  outbox is the only durable write queue (`query-client.ts:34-37`);
- **self-healing** — corrupt or incompatible shapes are deleted and treated as a
  cache miss (`persister.ts:80-99`).

The provider is keyed by `accountKey` in `AccountQueryCache`
(`apps/web/src/routes/__root.tsx:292-322`), so an account switch mounts a fresh
cache and the previous account's database is never hydrated.

### Outbox

The outbox is a single ordered array in IndexedDB, read back in insertion order
so queued edits survive a full offline reload
(`apps/web/src/core/outbox/store.ts:130-297`). Writes are serialized in-memory,
and cross-tab replay is serialized by the flush lock. Invalid persisted payloads
are deleted and treated as an empty queue rather than crashing the app
(`store.ts:164-181`).

### Authentication storage

Auth storage is intentionally split: `grocerun:auth-identity` survives a token
expiry so an offline cold boot can still identify the account, while
`grocerun:auth-token-cache` holds only a fresh short-lived JWT. Explicit logout
and online refresh failure clear both. See
[`auth-restoration.md`](./auth-restoration.md) for the full lifecycle.

## PWA App Shell

`vite-plugin-pwa` runs in `generateSW` mode
(`apps/web/vite.config.ts:18-24`):

| Setting | Value | Why |
|---|---|---|
| `strategies` | `generateSW` | Workbox generates the precache manifest at build time. |
| `registerType` | `autoUpdate` | Updates apply on the next open/reload without prompt fatigue. |
| `injectRegister` | `false` | Registration is deferred manually past the OIDC callback. |
| `manifest` | `false` | `public/manifest.json` is authored and linked by hand. |
| `devOptions.enabled` | `false` | No service worker in dev/test runs. |
| `globIgnores` | `**/webcrypto-liner*` | Excludes a large polyfill from the precache. |
| `navigateFallbackDenylist` | `/api/`, `/health`, `/config.js` | SPA fallback must not swallow API or runtime config. |

Runtime caching (`vite.config.ts:33-47`):

- `/config.js` → `StaleWhileRevalidate` in `grocerun-runtime-config`. Docker
  injects this file at container start, so it cannot be precached; the cached
  copy serves offline and refreshes behind the scenes.
- `/api/` → `NetworkOnly`. REST responses are owned by the persisted query
  cache, and the service worker must never serve stale API data.

### Safe registration

`registerAppServiceWorker()` (`apps/web/src/core/pwa/register.ts:60-80`) is
called from `RootLayout` after `window` `load`
(`apps/web/src/routes/__root.tsx:106-123`). It returns without registering when:

- test mode is active (`sessionStorage.__grocerun_test_token__`), or
- the URL carries OIDC authorization-response parameters (`code`, `state`,
  `error`) in the query string or hash (`register.ts:13,35-53`).

This prevents an `autoUpdate` reload from aborting the `oidc-spa` authorization
code exchange (`invalid_grant`). The virtual module import is isolated in
`apps/web/src/core/pwa/register-sw.ts` so unit tests never resolve it.

## Offline Write Lifecycle

```plantuml
@startuml
[*] --> Online : AccountQueryCache mounted
Online --> Offline : navigator.onLine = false / fetch fails
Online --> Online : foreground SSE invalidation + REST reads
Offline --> Offline : user edits item
Offline --> Queued : enqueue command in grocerun-outbox-{accountKey}-v1
Queued --> Queued : reload restores queue; overlay projects edits
Queued --> Flushing : window online / visibility visible
Flushing --> Flushing : transient failure -> backoff retry
Flushing --> Online : queue drained; queries invalidated
Offline --> Online : reconnect + token refresh
@enduml
```

Key transitions:

1. **Online** — reads resolve from REST, the foreground SSE stream invalidates
   affected query roots, and the outbox flushes immediately.
2. **Offline** — `useQuery` resolves cached data (`networkMode: 'offlineFirst'`),
   and the `"N changes pending"` pill appears as soon as a command is queued.
3. **Queued** — commands persist in IndexedDB; the pure `select` overlay projects
   them onto cached server data, so the UI updates instantly.
4. **Flushing** — `OutboxProvider` flushes on `window` `online` and on
   `visibilitychange` → visible (`OutboxProvider.tsx:72-90`). Transient failures
   keep the head command and back off.
5. **Online** — once drained, affected queries are invalidated and server truth
   replaces the projection with no flicker.

Online-only actions (`Start Shopping`, `Cancel Shopping`, `Complete Trip`,
`Household`/`Store`/`Section`/`Invitation` mutations) fail fast offline through
`requireOnline()` (`apps/web/src/core/query/network-status.ts:30-38`) and are
never queued.

## Connectivity and Pending State

- **Connectivity source** — `navigator.onLine` gates the flush and online-only
  mutations; the foreground SSE stream is the real-time convergence signal.
- **Pending indicator** — `PendingSyncPill`
  (`apps/web/src/components/pending-sync-pill.tsx:4-20`) reads `pendingCount`
  from `useOutboxCommands()` and renders `"N changes pending"` in the responsive
  shell (`apps/web/src/components/layout/responsive-shell.tsx:22`).
- **Queue subscription** — `useOutboxCommands()`
  (`apps/web/src/core/outbox/useOutboxCommands.ts:23-67`) mirrors the persisted
  queue into React state and re-renders on every store emit, including after
  `clear()`.
- **Logout warning** — when `pendingCount > 0`, `SettingsForm` shows a
  confirmation before discarding unsynced work
  (`apps/web/src/components/settings-form.tsx:166-210`).

## Local Data Operations

### Clear local cache & resync

`useClearLocalData()` (`apps/web/src/core/query/useClearLocalData.ts:13-24`):

1. calls `engine.clear()` so subscribers observe an empty queue and the pending
   pill resets immediately;
2. calls `clearAllLocalData(accountKey, { queryClient })`, which deletes the
   persisted query cache, the outbox entry, the in-memory cache, and any legacy
   RxDB databases (`apps/web/src/core/query/legacy-cleanup.ts:78-92`);
3. invalidates and refetches active queries from REST.

The Settings button renders as **Clear local cache & resync**
(`settings-form.tsx:288-307`).

### Logout

`onLogout()` clears the live outbox through `engine.clear()` before calling
`clearAllLocalData()`, then hands off to the auth logout
(`settings-form.tsx:89-99`). Clearing through the engine first ensures the
pending count drops before the shell unmounts.

### Legacy RxDB cleanup

On each account mount, `deleteLegacyRxDbDatabases()`
(`legacy-cleanup.ts:39-67`) enumerates `indexedDB.databases()` and deletes every
name matching `LEGACY_RXDB_DB_PATTERN = /^grocerun-.+-v9$/`
(`legacy-cleanup.ts:15`). Deleting a blocked database is treated as handled
because the stale store is inert. Un-synced writes inside a legacy database are
deliberately not migrated.

## Failure Modes

| Scenario | Detection | Behaviour | Source |
|---|---|---|---|
| Corrupt query-cache entry | Shape validation fails | Entry deleted; app refetches from REST. | `persister.ts:80-99` |
| Corrupt outbox entry | Schema validation fails | Entry deleted; queue behaves as empty. | `store.ts:164-181` |
| IndexedDB quota exceeded | `idb-keyval` rejects | Write is swallowed; the mutation stays in memory for the session and the app does not crash. | `store.ts:183-195`, `persister.ts:72-79` |
| Cache older than 30 days | Timestamp check | Entry discarded and current server state fetched. | `persister.ts:96-99` |
| Offline cold reload | Service worker serves precache | Shell boots; cached reads render; queued edits remain visible. | `vite.config.ts:18-49`, `__root.tsx:292-322` |
| `/config.js` offline | Workbox runtime cache | Cached copy is served; refresh happens when online. | `vite.config.ts:33-40` |
| Service worker would reload during OIDC callback | Callback params present | Registration is deferred; no reload. | `register.ts:60-80` |
| Legacy delete blocked by another tab | `onblocked` | Treated as handled; boot continues. | `legacy-cleanup.ts:22-32` |
| Logout with pending edits | `pendingCount > 0` | Confirmation dialog warns that unsynced changes are discarded. | `settings-form.tsx:166-210` |
| Clear cache while offline | Button is available | Local stores are wiped; refetch waits for connectivity. | `useClearLocalData.ts:13-24` |

## Tests and Verification Hooks

### Client-side

| File | Coverage |
|---|---|
| `apps/web/src/core/query/__tests__/persister.test.ts` | Account isolation, corrupt-entry recovery, max-age discard |
| `apps/web/src/core/query/__tests__/legacy-cleanup.test.ts` | `grocerun-*-v9` detection and deletion |
| `apps/web/src/core/outbox/__tests__/outbox-store.test.ts` | Persistence across reload, schema rejection, `clear()` notification |
| `apps/web/src/core/pwa/__tests__/register.test.ts` | Deferral on test mode and OIDC callback params |
| `apps/web/src/components/__tests__/settings-form.test.tsx` | Logout confirmation and clear-cache flow |
| `apps/web/src/components/__tests__/pending-sync-pill.test.tsx` | Pending count rendering |

### E2E

`apps/e2e/tests/offline-outbox.spec.ts` verifies offline reload from the cached
shell, queued edits surviving reload, and replay on reconnect, using Playwright
`context.setOffline(true/false)`. `revocation.spec.ts` and
`account-switch.spec.ts` verify local teardown.

### Verification hooks

1. **Storage inspection** — DevTools → Application → IndexedDB shows
   `grocerun-tq-cache-{accountKey}` and `grocerun-outbox-{accountKey}-v1`.
2. **Pending state** — the `data-testid="pending-sync-pill"` element reflects the
   live outbox length.
3. **Service worker** — DevTools → Application → Service Workers shows the
   Workbox worker; Cache Storage shows the precache and `grocerun-runtime-config`.
4. **Test token** — `sessionStorage.__grocerun_test_token__` bypasses OIDC in
   manual/E2E runs.

## Related Docs

- [`outbox-and-query-sync.md`](./outbox-and-query-sync.md) — persisted query
  cache, FIFO outbox, pure overlay, and idempotent replay.
- [`sse-resync-broadcast.md`](./sse-resync-broadcast.md) — foreground SSE
  invalidation.
- [`auth-restoration.md`](./auth-restoration.md) — durable identity and offline
  shell.
- [`soft-delete-cascade.md`](./soft-delete-cascade.md) — soft-delete and
  restore-on-create semantics.
- [Workbox documentation](https://developer.chrome.com/docs/workbox/) — service
  worker caching strategies.
