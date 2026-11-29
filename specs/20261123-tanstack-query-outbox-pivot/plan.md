# Plan: Replace Local Database Replication With Persisted Query Cache, Command Outbox, and Offline App Shell

> Step 2 of the dev mini-cycle. Solution space exploration → chosen approach → adversarial review.

**Slug:** `20261123-tanstack-query-outbox-pivot` **Last updated:** 2026-11-23 **Status:** PLANNED

---

## What This Document Answers

- Which areas does this actually affect (verified against code, not guessed)?
- What are the viable approaches and their trade-offs?
- Which approach did we choose and why?
- How does the chosen approach work (architecture, interfaces, UI, test strategy)?
- What ordered slices will this land as, and how is each one verified?
- What pushback came from adversarial review and what changed?

## What's Out of Scope (Deferred)

- **Code correctness review** — Step 4 (`code-review.md`)
- **Canonical `docs/` & `wiki/` promotion** — Step 5 (`docs-promote`, superseding `GRO-ADR-007` and updating `docs/constraints/local-first-and-sync.md`, `docs/technical-design/`, `docs/diagrams/`)

---

## Exploration

Three parallel recon lanes (`@explorer` backend, `@explorer` frontend/E2E, `@librarian` TanStack Query v5 + `vite-plugin-pwa`) verified `spec.md`'s affected areas against live code:

1. **Latent RxDB push bug confirmed (`apps/server/src/sync/collections/list-item-sync.ts:56-69`):** `SyncPushListItemSchema.strict()` (`apps/_shared/dtos/src/index.ts:184-194`) omits `createdAt`, while pull docs and RxDB `schema.ts:181` require it — causing `POST /api/v1/sync/listItem/push` to fail with `400` on every push (masked in single-device tests by local RxDB optimism; exposed by `shopping-journey.spec.ts:225`).
2. **Backend REST read & write inventory (`apps/server/src/`):**
   - **Already complete:** `GET /api/v1/lists/:listId` (`lists.service.ts:104-133`, full nested list + store + sections + items + item) and `GET /api/v1/household-overview` (`household-overview.service.ts:18-50`, households → stores → active lists + `_count.items`).
   - **Read gaps:** No `GET /api/v1/items/store/:storeId` (full active catalog for offline prefetch/search), and `GET /api/v1/households` (`households.service.ts:17-28`) returns `_count.users` without member identities or active invitations needed by `useSettingsHouseholds()`.
   - **Write gaps:** `POST /lists/items/add` (`lists.service.ts:153-239`) already uses `prisma.$transaction` and restore-on-create, but does not accept optional client-generated `itemId`/`listItemId` or `Idempotency-Key`. `DELETE /lists/items/:listItemId` (`:321-341`) returns `404` if already soft-deleted (not idempotent). REST errors return plain messages without machine-readable codes (`LIST_COMPLETED`, `MEMBERSHIP_REVOKED`).
   - **SSE:** `SseBroadcastService` (`sync/sse-broadcast.service.ts`), `SseSyncBroadcastService` (`shared/sse-sync-broadcast.service.ts`, 23 call sites across 6 services), and `GET /api/v1/sync/stream` (`sync/sync.controller.ts:97-142`, whitelisted in `auth/auth.guard.ts:111-118`) are cleanly separable from the 12 RxDB pull/push files.
3. **Frontend surface (`apps/web/src/`):**
   - Exactly **17 files** import `@/core/rxdb`, `useRxQuery`, or `useRxMutation`: 4 shell/error call sites (`routes/lists.tsx`, `routes/stores.tsx`, `components/error-boundary.tsx`, `components/settings-form.tsx`), 2 core helpers (`useRxQuery.ts`, `useRxMutation.ts`), and 11 feature hook files (`useDashboard`, `useListQueries`, `useLists`, `useAddItem`, `useItems`, `data-access`, `useStore`, `useSections`, `useStoreDirectory`, `useHouseholds`, `useInvitations`). All UI components are insulated behind those hooks.
   - **Offline cold-boot auth blockers (`AC-008`):** `token-cache.ts:122` destructively clears expired cached auth (losing `user.sub`), `guard.ts:14-22` redirects offline expired users to `/login`, and `__root.tsx:82` blocks mounting `AuthenticatedShell` behind `<OidcInitializationGate>` which hangs on `PageLoading` offline.
   - **Logout UI:** Lives solely in `components/settings-form.tsx:131-146`; `"Force clean & resync"` is at `settings-form.tsx:215-234` (rename to `"Clear local cache & resync"` per `AC-010`).
   - **PWA assets:** `index.html` and `public/manifest.json` + icons already exist; zero Service Worker registration exists. Production Docker injects `/config.js` dynamically (`vite.config.ts:15-45`, `scripts/docker-entrypoint.sh`), so `/config.js` must be runtime-cached.
4. **Playwright E2E baseline root causes (`apps/e2e/`):**
   - Alternating `read ECONNRESET` at `helpers/test-auth.ts:141`: `truncateAll()` spawns 11 sequential `execFileSync('npx prisma db execute')` subprocesses, straddling Node's 5s default HTTP keep-alive timeout.
   - `tests/smoke.spec.ts:20`: stale `'Sign in with Google'` selector (`routes/login.tsx:37-43` renders `'Sign in'`).
   - `tests/shopping-journey.spec.ts:225`: caused by the `SyncPushListItemSchema.strict()` bug above.
5. **Library compatibility (`@librarian`):** `@tanstack/react-query@^5.108.3`, `@tanstack/react-query-persist-client@^5.108.3`, `idb-keyval@^6.3.0`, and `vite-plugin-pwa@^2.0.0` all support React 19 / Vite 6 cleanly.

---

## Problem Statement

Replace Grocerun's RxDB replication engine (`apps/web/src/core/rxdb/` + 12 server pull/push sync files) with a single-authority REST API, account-scoped IndexedDB-persisted TanStack Query v5 cache, sequential idempotent FIFO command outbox with a pure `select` optimistic overlay, foreground-only SSE invalidation at `/api/v1/sync/stream`, offline-tolerant expired-JWT cold boot, and `vite-plugin-pwa` app-shell caching — verified by CI (`lint`, `typecheck`, `test`, `build`) and a 100%-green local Playwright E2E suite.

---

## Alternatives Considered

### D1 — Server Command Idempotency
- **Option A (`ProcessedCommand` SQLite table + client `cuid2` IDs):** One small Prisma model (`ProcessedCommand`: `key PK, userId, statusCode, responseJson, createdAt`, 7-day lazy prune) checked inside `prisma.$transaction` via `Idempotency-Key` header. Exact response replay for all 5 offline mutations even if another user edits/deletes the row 1s later.
- **Option B (No table — PK/upsert heuristics):** Zero Prisma migration, but retry after a concurrent delete by another member returns a spurious 404 toast.

### D2 — Optimistic UI vs. Background Refetches (`EC-004`)
- **Option A (Pure `select` outbox overlay):** TanStack Query cache stores raw server truth; `applyOutboxOverlay(serverData, pendingCommands)` projects pending offline mutations reactively. Zero refetch flicker, live remote edits still arrive while flushing, instant rollback on 4xx rejection, and zero cache/outbox drift on offline reload.
- **Option B (`setQueryData` + `enabled: !hasPending`):** Less projection code, but pauses incoming remote updates while any command is queued and risks drift across throttled IDB saves.

### D3 — SSE Stream Endpoint Path
- **Option A (Keep `GET /api/v1/sync/stream`):** Zero churn to `vite.config.ts` SSE proxy, `AuthGuard` regex, or homelab/ops debugging configs while still deleting all `/sync/:collection/{pull,push}` endpoints.
- **Option B (Rename to `/api/v1/events/stream`):** Cleaner naming, but requires updating proxy/guard/ops configs.

### D4 — PWA Service Worker Updates with `oidc-spa`
- **Option A (Deferred `autoUpdate` + `__BUILD_HASH__` buster):** Register SW manually *after* `oidcEarlyInit` settles; never reload during `?code=&state=` OIDC callback; updates apply seamlessly on next open/reload with zero prompt fatigue.
- **Option B (`registerType: 'prompt'` toast):** Never reloads automatically, but family members may stay on stale bundles until dismissing/tapping reload.

---

## Chosen Approach

**Options Selected:** **D1 Option A** (`ProcessedCommand` table + client `cuid2` IDs), **D2 Option A** (pure `select` outbox overlay), **D3 Option A** (keep `GET /api/v1/sync/stream`), and **D4 Option A** (deferred `autoUpdate` + `__BUILD_HASH__` buster).

### Design

```plantuml
@startuml
package "Web Client (Vite 6 + React 19 + PWA)" {
  [Workbox SW\nprecache shell + SWR /config.js\nNetworkOnly /api/*] as SW
  [Auth Core (@/core/auth)\ndurable cached identity +\nfresh JWT + offline gate bypass] as Auth
  [PersistQueryClientProvider\nkey={accountKey}\nidb-keyval grocerun-rq-{sub}-v1] as TQ
  [FIFO Outbox Store\nidb-keyval grocerun-outbox-{sub}-v1\nBroadcastChannel/Lock dedup] as Outbox
  [Pure select Overlay\napplyOutboxOverlay(server, pending)] as Overlay
  [Foreground SSE Client\nEventSource /api/v1/sync/stream\nvisible-only -> invalidateQueries] as SSEClient
  [11 Feature Hooks + UI\nPending Pill + Rejection Toast\nLogout Confirm] as UI
}

package "NestJS Server (Single Container)" {
  [Domain REST Controllers\nLists, Items, Stores, Sections,\nHouseholds, Invitations, Users] as REST
  [Idempotency Helper\nProcessedCommand table\nIdempotency-Key + 7d prune] as Idemp
  [SseBroadcastService +\nSyncStreamController\nGET /api/v1/sync/stream] as SSESrv
  [Prisma ORM -> SQLite] as DB
}

UI --> TQ : useQuery (select=Overlay)
UI --> Outbox : enqueue offline item cmds
Outbox --> Overlay : pending slice
Outbox --> REST : FIFO 1-by-1 + Idempotency-Key
TQ --> REST : GET (offlineFirst)
REST --> Idemp : $transaction check/save
Idemp --> DB
REST --> SSESrv : notifyChanged / notifyHouseholdRemoved
SSESrv --> SSEClient : SYNC_CHANGED / HOUSEHOLD_REMOVED
SSEClient --> TQ : invalidateQueries / removeQueries
SSEClient --> Outbox : drop household cmds on revocation
Auth --> TQ : accountKey scoping
Auth --> Outbox : accountKey scoping
@enduml
```

### Affected Interfaces

- **Prisma (`apps/server/prisma/schema.prisma` + new migration):**
  - Add `ProcessedCommand { userId String, key String, statusCode Int, responseJson String, createdAt DateTime @default(now()), @@id([userId, key]), @@index([createdAt]) }`.
- **Shared DTOs (`apps/_shared/dtos/src/index.ts`):**
  - Extend `AddItemSchema` with optional `itemId?: string`, `listItemId?: string`, `idempotentMerge?: boolean`.
  - Remove sync-only schemas (`SyncPullParamsSchema`, `SyncPushListItemSchema`, `SyncPushItemSchema`) and unused `RemoveItemSchema` / `ListIdSchema`.
- **Server REST & SSE (`apps/server/src/`):**
  - Add `GET /api/v1/items/store/:storeId` (all active `deleted: false` catalog items for a store, ordered by `purchaseCount desc, name asc`).
  - Extend `GET /api/v1/households` (or add `GET /api/v1/households/settings`) to include `users` (`id, name, email, image`) and active `invitations` so `useSettingsHouseholds()` needs zero extra round-trips.
  - Add `IdempotencyService` (`apps/server/src/shared/idempotency.service.ts`) used by `POST /lists/items/add`, `PATCH /lists/items/toggle`, `PATCH /lists/items/quantity`, `DELETE /lists/items/:listItemId`, and `PATCH /items/:id` when `Idempotency-Key` header is present. Runs inside `prisma.$transaction`; **only 2xx responses are persisted** (`4xx`/`5xx` roll back and are never cached); on concurrent `P2002` unique conflict for `(userId, key)`, re-read and return the committed `ProcessedCommand` row.
  - Make `POST /lists/items/add` honor optional client `itemId`/`listItemId` inside `$transaction` and return the canonical active `ListItem` (200) on duplicate when `idempotentMerge: true` (`EC-002`).
  - Make `DELETE /lists/items/:listItemId` idempotent (200 `{ success: true }`) when the row belongs to an accessible non-completed list and is already soft-deleted (`EC-005`).
  - Add machine-readable `code` (`LIST_COMPLETED`, `MEMBERSHIP_REVOKED`, `NOT_FOUND`) to REST error responses on list/item endpoints (`AC-007`).
  - Delete all 12 RxDB pull/push files in `apps/server/src/sync/`, retaining only `sse-broadcast.service.ts` + lean `sync-stream.controller.ts` (`GET /api/v1/sync/stream`) + `sync.module.ts`.
- **Web Core (`apps/web/src/core/`):**
  - `core/lib/api.ts`: Accept optional `{ headers?: Record<string, string> }` on `post`/`patch`/`delete` (for `Idempotency-Key`), expose `public code?: string` on `ApiError` parsed from `errorData.code`, and attempt `refreshAccessToken()` on `401` whenever `accessToken || hasDurableIdentity()` (only calling `invalidateSession()` if online refresh fails).
  - `core/query/`: `QueryClient` (`networkMode: 'offlineFirst'`, `gcTime: 7d`, `staleTime: 30_000`), throttled `idb-keyval` persister (`grocerun-rq-${accountKey}-v1`; multi-tab cache writes are intentionally last-write-wins, converging via SSE + focus invalidation per `EC-006`), `buster: __BUILD_HASH__`, `shouldDehydrateMutation: () => false`, `clearLocalCacheAndResync()`, and legacy `grocerun-*-v9` IndexedDB cleanup on boot (`AC-010`).
  - `core/outbox/`: Account-scoped `idb-keyval` FIFO queue (`grocerun-outbox-${accountKey}-v1`), `navigator.locks` (with localStorage lease fallback) multi-tab flush dedup (`EC-006`), sequential flusher (`5xx`/network/`401` retry with backoff; `400`/`403`/`404` drop + toast + invalidate), **canonical ID remapping** (when `ADD_ITEM` returns a server `listItem.id !== cmd.payload.listItemId` or `itemId`, rewrite all remaining queued commands referencing the client ID to the canonical server ID and persist before flushing the next command — `EC-001` + `EC-002`), `drainOutboxForList(listId, timeoutMs)` for `Complete Trip` (`AC-006`), `purgeHouseholdFromOutbox(householdId)` (`AC-009`), and pure `applyOutboxOverlay()` (`EC-004`).
  - `core/sse/`: Foreground-only `EventSource('/api/v1/sync/stream?token=...')` that closes on `document.hidden`, reconnects + invalidates on `visibilitychange` → visible / `online`, maps `SYNC_CHANGED` collections → `queryClient.invalidateQueries()`, and handles `HOUSEHOLD_REMOVED` → purge outbox + remove queries (`AC-005`, `AC-009`).
  - `core/auth/`: Separate durable cached identity (`grocerun:auth-identity`, cleared only on explicit logout or online 401 refresh failure) from fresh JWT (`grocerun:auth-token-cache`). On offline cold boot (`!navigator.onLine` + durable cached identity), mount an `OfflineAuthenticatedShell` (context-backed `useAuth` mode reading durable identity **without calling `useOidc()`**) and transition to live `OidcInitializationGate` / `refreshAccessToken()` on `window` `online` before outbox flush starts (`AC-008`).
  - `core/pwa/`: Manual `registerSW` called from `RootLayout` (`apps/web/src/routes/__root.tsx`) inside a `useEffect` after `window` `load` and only when `!new URLSearchParams(window.location.search).has('code')` (skipping OIDC callback URLs); `vite-plugin-pwa` `generateSW` with `StaleWhileRevalidate` for `/config.js`, explicit `NetworkOnly` for `/^\/api\//`, `navigateFallbackDenylist: [/^\/api\//, /^\/health/]`, `globIgnores: ['**/webcrypto-liner*']`, `devOptions.enabled: false`.
  - Delete `apps/web/src/core/rxdb/`, `core/lib/useRxQuery.ts`, `core/lib/useRxMutation.ts`, and remove `rxdb` + `dexie` + `z-schema` from `apps/web/package.json`.

### Test Design

**Level decisions (verified against `.github/workflows/test.yml`):**
- **CI `test` job (`npm run lint && npm run typecheck && npm test && npm run build`):**
  - `@grocerun/dto` Vitest unit tests (`apps/_shared/dtos/src/index.test.ts`)
  - `grocerun-server` Vitest + Supertest integration tests on real SQLite (`createTestApp()`, `makeTestToken()`, `clearDomainData()` — never mocking Prisma or `AuthGuard`)
  - `grocerun-web` Vitest + RTL unit/hook/component tests (jsdom, `vi.useFakeTimers()`, injected storage/fetch boundaries)
- **Local-only (`./scripts/run-e2e.sh`):** Playwright Chromium E2E journeys (`apps/e2e/tests/*.spec.ts`, `serviceWorkers: 'block'` for deterministic test runs, plus a dedicated offline/PWA verification check). Never cited as automated CI coverage.

**Behaviour list per slice:**

| Slice | ID | Behaviour (AC/EC) | Seam | Level | Fails when / who notices | Runs in | Test (filled in at Step 3) |
|---|---|---|---|---|---|---|---|
| 1 | 1.1 | `GET /items/store/:storeId` returns active catalog items & blocks non-members (`AC-001`) | `ItemsController` HTTP | Server integration | Offline store catalog missing or cross-household leak | CI `npm test` | `apps/server/test/items/store-catalog.spec.ts` |
| 1 | 1.2 | `GET /households` (settings view) includes members & active invitations (`AC-001`) | `HouseholdsController` HTTP | Server integration | Household settings screen missing members/invites | CI `npm test` | `apps/server/test/households/household-view.spec.ts` |
| 1 | 1.3 | `Idempotency-Key` replays exact cached 200/201 response across all 5 offline mutations (`AC-003`) | `ListsController` / `ItemsController` HTTP | Server integration | Flaky-network retry creates duplicate items or false 404 | CI `npm test` | `apps/server/test/lists/idempotency.spec.ts` |
| 1 | 1.4 | `POST /lists/items/add` honors client `itemId`/`listItemId` atomically & merges concurrent duplicate adds (`EC-001`, `EC-002`) | `ListsController` HTTP | Server integration | Offline add→toggle chain 404s or Alice+Bob duplicate errors | CI `npm test` | `apps/server/test/lists/client-ids.spec.ts` |
| 1 | 1.5 | `DELETE /lists/items/:id` is idempotent on already-soft-deleted item; `LIST_COMPLETED` returns 400 `code: 'LIST_COMPLETED'` (`AC-007`, `EC-005`) | `ListsController` HTTP | Server integration | Outbox gets spurious 404 or generic error toast on completed list | CI `npm test` | `apps/server/test/lists/remove-idempotent.spec.ts`, `apps/server/test/lists/error-codes.spec.ts` |
| 2 | 2.1 | Expired JWT offline cold boot keeps cached identity & passes `requireAuth()` without wiping identity (`AC-008`) | `@/core/auth` (`token-cache`, `session`, `guard`) | Web unit | Shopper reopening PWA offline after 1h gets locked out at `/login` | CI `npm test` | `apps/web/src/core/auth/__tests__/{token-cache,guard,OfflineAuthenticatedShell}.test.ts*`, `apps/web/src/core/lib/__tests__/api.test.ts` |
| 2 | 2.2 | Per-account persisted TQ store isolates accounts, recovers from corrupt IDB, and refetches cleanly after >30d offline without tombstone limits (`AC-009`, `AC-011`, `EC-008`) | `core/query/persister` | Web unit | User B sees User A's cache, corrupt IDB white-screens app, or long offline fails | CI `npm test` | `apps/web/src/core/query/__tests__/persister.test.ts` |
| 2 | 2.3 | Foreground-only SSE closes when `document.hidden`, reconnects + invalidates on visible, and purges household on `HOUSEHOLD_REMOVED` (`AC-005`, `AC-009`) | `core/sse/event-stream` | Web unit (`vi.useFakeTimers`) | Hidden tab drains battery or revoked household stays visible | CI `npm test` | `apps/web/src/core/sse/__tests__/event-stream.test.ts` |
| 3 | 3.1 | FIFO outbox persists across reload, flushes sequentially (1-by-1), remaps client IDs to canonical server IDs on `ADD_ITEM` merge/restore, retries `5xx`/network/`401`, and drops `400`/`403`/`404` with toast + invalidation (`AC-002`, `AC-007`, `EC-001`, `EC-002`, `EC-003`) | `core/outbox/outbox-engine` | Web unit (`vi.useFakeTimers`) | Out-of-order/unmapped add→toggle 404s, 4xx blocks queue, or 5xx drops edits | CI `npm test` | `apps/web/src/core/outbox/__tests__/{outbox-store,outbox-engine}.test.ts` |
| 3 | 3.2 | `applyOutboxOverlay()` projects pending add/toggle/qty/remove/edit onto server `ListDetail` & `Catalog` without flicker (`AC-004`, `EC-004`, `EC-005`) | `core/outbox/overlay` | Web unit | Mid-flush SSE refetch unchecks items or add-then-remove leaves ghost row | CI `npm test` | `apps/web/src/core/outbox/__tests__/overlay.test.ts` |
| 3 | 3.3 | `drainOutboxForList()` flushes before `Complete Trip` and fails cleanly without losing edits when offline/timeout (`AC-006`) | `core/outbox/outbox-engine` | Web unit (`vi.useFakeTimers`) | Completing trip loses checked offline items | CI `npm test` | `apps/web/src/core/outbox/__tests__/outbox-engine.test.ts` |
| 3 | 3.4 | Multi-tab lock prevents duplicate concurrent flush of the same command; `purgeHouseholdFromOutbox()` drops revoked commands (`EC-006`, `AC-009`) | `core/outbox/outbox-engine` | Web unit | Two tabs double-fire commands or revoked user pushes stale edits | CI `npm test` | `apps/web/src/core/outbox/__tests__/{outbox-lock,outbox-engine}.test.ts` |
| 4 | 4.1 | Migrated list/store/household hooks render optimistic offline edits, show `"N changes pending"` pill, and reject online-only mutations offline (`AC-002`, `EC-007`) | Feature hooks + `PendingSyncPill` | Web RTL component | UI shows stale state, missing pending pill, or silently queues lifecycle actions | CI `npm test` | `apps/web/src/features/lists/hooks/__tests__/offline-hooks.test.tsx`, `apps/web/src/components/__tests__/pending-sync-pill.test.tsx` |
| 4 | 4.2 | Logout confirms before discarding pending edits & wipes local cache/outbox; Settings `"Clear local cache & resync"` resets cleanly; legacy `grocerun-*-v9` DBs removed (`AC-009`, `AC-010`) | `SettingsForm` + `legacy-cleanup` | Web RTL component / unit | Logout silently loses unsynced edits or legacy RxDB DBs linger | CI `npm test` | `apps/web/src/components/__tests__/settings-form.test.tsx`, `apps/web/src/core/query/__tests__/legacy-cleanup.test.ts` |
| 4 | 4.3 | Zero `rxdb` imports/deps and zero `/sync/:collection/{pull,push}` routes remain; bundle size < pre-pivot `1,085 kB` (`AC-010`, `AC-012`) | Build + static check | Static / build | Leftover RxDB code bloats bundle or dead sync routes remain | CI `npm run build` (bundle delta verified locally in slice report) | `npm run build` (`849.67 kB` main / `257.76 kB` gzip; `-21.7%`) + grep check (`0` hits) |
| 5 | 5.1 | Production build emits Workbox SW precaching app shell, runtime-caching `/config.js` (`SWR`), keeping `/api/*` `NetworkOnly`, ignoring `webcrypto-liner*`, and deferring SW registration past OIDC callback (`AC-001`, `AC-008`) | `vite.config.ts` + `core/pwa/register` | Web unit + build inspection | Offline cold reload fails, `/config.js` missing, or SW breaks OIDC `?code=` | CI `npm test` + `npm run build` | `apps/web/src/core/pwa/__tests__/register.test.ts` + `apps/web/dist/sw.js` build verification |
| 6 | 6.1 | Baseline Playwright E2E green (`smoke.spec.ts` `'Sign in'`, `ECONNRESET`-free fixture seeding, collaborative shopping convergence) + offline queue/reload, conflict rejection, revocation, and account-switch E2E journeys pass (`AC-001`–`AC-012`) | Browser E2E (`./scripts/run-e2e.sh`) | Playwright E2E | End-to-end regression in real Chromium + SQLite stack | **Local-only** (`./scripts/run-e2e.sh`) | `apps/e2e/tests/{offline-outbox,revocation,account-switch,smoke,list-journey,shopping-journey}.spec.ts` (21/21 passed) |

**Hard cases and harness:**
- Backoff/timeout (`drainOutboxForList`, `5xx` retry, 15s/20s SSE watchdog): deterministic `vi.useFakeTimers()`.
- Real SQLite idempotency + `$transaction` concurrency: `createTestApp()` + `clearDomainData()` in `apps/server/test/`.
- Offline cold boot & network toggle in E2E: Playwright `context.setOffline(true/false)` + `page.reload()`.

**Existing test impact:**
- **Delete (Slice 4):** Server RxDB pull/push tests (`apps/server/test/sync/{item-push,listitem-push,pull-all-collections,section-sync,sync.service,unique-constraint-regression}.spec.ts`, `test/shared/sync-helpers.spec.ts`) and web RxDB tests (`apps/web/src/core/rxdb/__tests__/{account-scoping,sync-stream}.test.ts`), replaced by Slices 1–4 server integration + web query/outbox/SSE tests.
- **Keep & update:** `apps/server/test/sync/sse-broadcast.spec.ts`, `apps/server/test/sync/sse-notify.spec.ts`, `apps/server/test/lists/state-machine.spec.ts`, `apps/server/test/auth/household-access.spec.ts`, `apps/server/test/smoke/soft-delete.spec.ts`, and all web component/auth tests.

**Exempt from red-first:** Prisma migration DDL (`ProcessedCommand`), `package.json` dependency swaps, `vite.config.ts` plugin wiring, and `specs/BACKLOG.md` supersession updates (verified via build/typecheck/static checks and break-it checks on runtime logic).

---

## Delivery Slices

| # | Slice | Intent | Touches | Done when |
|---|---|---|---|---|
| 1 | **Backend REST Views, Idempotency & Error Codes** | Add `ProcessedCommand` migration + `IdempotencyService`, `GET /items/store/:storeId`, household settings members/invites view, client IDs + `idempotentMerge` on `addItem`, idempotent `removeItem`, and machine-readable error codes. | `apps/server/prisma/`, `apps/server/src/{shared,lists,items,households}/`, `apps/_shared/dtos/`, `apps/server/test/` | Behaviours `1.1`–`1.5` green; `npm run lint && npm run typecheck && npm test` pass. |
| 2 | **Frontend Persisted TQ Core, Offline Auth & Foreground SSE** | Install `@tanstack/react-query` + persist + `idb-keyval`; build `core/query/`, durable cached identity + offline `OidcInitializationGate` bypass in `core/auth/` + `__root.tsx`, and foreground-only `core/sse/`. | `apps/web/package.json`, `apps/web/src/core/{query,auth,sse}/`, `apps/web/src/routes/__root.tsx` | Behaviours `2.1`–`2.3` green. |
| 3 | **FIFO Command Outbox & Pure `select` Overlay** | Build account-scoped IndexedDB FIFO outbox, sequential flusher with `Idempotency-Key` + 4xx/5xx/401 handling, multi-tab lock dedup, `drainOutboxForList`, `purgeHouseholdFromOutbox`, and `applyOutboxOverlay`. | `apps/web/src/core/outbox/` | Behaviours `3.1`–`3.4` green. |
| 4 | **Migrate 11 Hooks, UI Polish & Retire RxDB + Server Sync** | Migrate all 11 feature hook files + 4 `resetRxDb` call sites; route `PendingSyncPill` + logout pending-edits confirmation + `"Clear local cache & resync"` to `@designer`; add legacy `grocerun-*-v9` DB cleanup; delete `apps/web/src/core/rxdb/`, `useRxQuery`, `useRxMutation`, `rxdb`/`dexie`/`z-schema` deps, and 12 server pull/push sync files. | `apps/web/src/features/`, `apps/web/src/components/`, `apps/web/src/routes/`, `apps/server/src/sync/`, `apps/_shared/dtos/` | Behaviours `4.1`–`4.3` green; `npm run lint && npm run typecheck && npm test && npm run build` pass with measurable bundle reduction. |
| 5 | **PWA Offline App Shell (`vite-plugin-pwa`)** | Add `vite-plugin-pwa` (`generateSW`, `/config.js` SWR, `/api/*` `NetworkOnly`, `webcrypto-liner*` ignore, `devOptions.enabled: false`) and safe deferred `registerSW` after `oidcEarlyInit`. | `apps/web/vite.config.ts`, `apps/web/src/core/pwa/`, `apps/web/src/main.tsx`, `.gitignore` | Behaviour `5.1` green; production `dist/sw.js` verified. |
| 6 | **E2E Baseline Fixes, Offline/Revocation Journeys & Backlog Update** | Fix `apps/e2e/helpers/test-auth.ts` (`ECONNRESET` via single SQLite reset / `Connection: close`), fix `smoke.spec.ts` `'Sign in'`, add offline queue/conflict/revocation E2E specs, verify 100% green `./scripts/run-e2e.sh`, and mark `GROCERUN-65B, 70, 71, 72, 73, 48, 60` superseded in `specs/BACKLOG.md`. | `apps/e2e/`, `specs/BACKLOG.md` | Behaviour `6.1` green (100% Playwright E2E pass) + full CI gate green. |

---

## Adversarial Review Outcome

- **Concern raised:** `SyncPushListItemSchema.strict()` latent 400 bug showed how easily dual REST/sync schemas drift. → **Resolution:** Clean big-bang deletion of all 12 server pull/push sync files in Slice 4; single REST authority.
- **Concern raised:** Production Docker serves `/config.js` dynamically at container start; standard precaching would miss it offline. → **Resolution:** Explicit `StaleWhileRevalidate` runtime cache rule for `/config.js` in Slice 5.
- **Concern raised:** `vite-plugin-pwa` `autoUpdate` can interrupt `oidc-spa` `?code=&state=` login exchange with `invalid_grant`. → **Resolution:** `injectRegister: false` + manual `registerSW` after `oidcEarlyInit` settles, guarding against OIDC callback params.
- **Concern raised:** `readCachedAuth()` destructively deletes expired tokens and `OidcInitializationGate` hangs forever offline. → **Resolution:** Separate durable cached identity from fresh JWT and bypass `OidcInitializationGate` when offline with a non-logged-out cached identity (Slice 2).
- **Concern raised (`plan-reviewer` `HIGH-1`):** Bypassing `OidcInitializationGate` offline would crash `useAuth()` (which calls `useOidc()`) and `api.ts:48` skips `refreshAccessToken()` on `401` when `accessToken` is `null`. → **Resolution:** Added `OfflineAuthenticatedShell` (context-backed `useAuth` mode reading durable identity without calling `useOidc()`) and updated `api.ts` 401 refresh guard to `accessToken || hasDurableIdentity()`.
- **Concern raised (`plan-reviewer` `HIGH-2`):** `ADD_ITEM` merge/restore can return a canonical server `listItemId` different from the client's `cuid2`, causing subsequent queued `TOGGLE_ITEM`/`UPDATE_QUANTITY` commands (`EC-001`) to 404. → **Resolution:** Added canonical ID remapping in the outbox flusher across remaining queued commands whenever `ADD_ITEM` returns a different `listItem.id` or `itemId`.
- **Concern raised (`plan-reviewer` `HIGH-3`):** `ProcessedCommand` needed explicit cross-user scoping, success-only caching, and concurrent `P2002` retry handling. → **Resolution:** Changed PK to `@@id([userId, key])`, restricted persistence strictly to `2xx` responses, and added `P2002` catch-and-reread.
- **Concern raised (`plan-reviewer` `MEDIUM-1/2/3`, `LOW-1`):** `api.ts` lacked `headers` / `ApiError.code`; `registerSW` belongs in `RootLayout` (`__root.tsx`), not `main.tsx`; `AC-011` and multi-tab LWW read-cache semantics needed explicit rows/notes. → **Resolution:** Folded all four amendments into `Affected Interfaces` and `Test Design`.

## Open Questions

None — all design decisions (D1–D4), delivery slices, and Test Design behaviour lists are resolved.
