# Replace Local Database Replication With Persisted Query Cache, Command Outbox, and Offline App Shell

> **Supporting context:** [`architecture-rationale.md`](./architecture-rationale.md) records the pre-spec architectural trade-offs, diagrams, `specs/BACKLOG.md` impact analysis, and blast-radius baseline. Technical library/endpoint/schema choices carry into Step 2 (`plan.md`).

## Context

Grocerun is a server-authoritative collaborative household grocery app where only shopping-item and catalog-item edits (`Item` and `ListItem`) need offline tolerance inside grocery stores. Today, the app maintains a full client-side replicating database (`RxDB` + 6 synced collections + 15 server sync modules) to serve all reads and replicate those two entities, while `Household`, `Store`, `Section`, and `List` already mutate via REST.

That split creates dual write paths, non-transactional multi-step item creation, whole-document conflict rejections on independent field edits, and an unstarted 6–7 ticket sync-hardening queue (`GROCERUN-65B, 70, 71, 72, 73, 48, 60`). Meanwhile, reloading the app while completely offline still fails because static app assets are not cached offline, and upcoming product features (ordering, activity feed, item photos, trip history, zero-auth public list sharing) do not fit an eager local replica model.

Replacing local database replication now — before executing the unstarted RxDB hardening queue — establishes a single REST write authority, delivers true end-to-end offline shopping (including cold offline app reloads), and removes ongoing schema-migration and sync-engine tax from future product work.

## Scope

1. **Single-authority REST + persisted client read cache:**
   - Replace all client-side replicated database reads with a persisted, account-scoped query cache backed by the server's REST API.
   - Prefetch and persist active household/store/list/catalog data so previously visited stores and lists remain readable and searchable while offline.
2. **Offline-tolerant item mutations via ordered command outbox:**
   - Allow all `Item` and `ListItem` edits — toggling checked state, updating quantity/unit/purchased quantity, adding an item (including new catalog item creation), removing an item from a list, and editing catalog item attributes (name, section, note, default unit) — to update the UI optimistically, persist locally across browser reloads, and replay sequentially in order once online.
   - Make command replay idempotent so network drops between server commit and client response never duplicate records or corrupt state.
   - Keep list lifecycle transitions (`Start Shopping`, `Cancel Shopping`, `Complete Trip`) and administrative mutations (`Household`, `Store`, `Section`, `Invitation`, `User`) online-only.
   - Automatically drain any pending offline edits for the list before submitting `Complete Trip`.
3. **Offline app-shell boot & expired-token offline tolerance (PWA):**
   - Cache the web app shell so an already-authenticated user can cold-load/reload Grocerun while completely offline and still view cached lists and queue item edits.
   - Allow an already-authenticated, non-logged-out user to view cached local data and queue edits offline even if their short-lived access token has expired while offline, refreshing or re-authenticating once back online before flushing queued edits.
4. **Pending & conflict UX:**
   - Display a subtle pending indicator whenever offline edits are queued (`"N changes pending"` or equivalent) and clear it once synced.
   - On permanent server rejection of a queued edit (e.g., list completed, item/list deleted, or household membership revoked), drop the rejected command without blocking subsequent unrelated commands, show a toast explaining why it could not be applied, and reconcile the UI to server truth.
   - Preserve the Settings `"Clear local cache & resync"` escape hatch.
   - Confirm before discarding un-synced offline edits when the user explicitly taps Log Out; once confirmed (or when nothing is pending), wipe all local cached data and queued commands immediately.
5. **Foreground-only real-time multi-device convergence & strict account/revocation isolation:**
   - Keep real-time multi-device updates via server-sent events driving targeted cache invalidation while the tab is visible; close/pause live streaming when the tab is hidden (no continuous background polling) and resync on focus or reconnect.
   - Enforce strict per-account local cache/outbox isolation on account switch and logout, and durable teardown/purge of cached data and queued commands when household access is revoked or a household is left/deleted.
6. **Clean big-bang cutover & retirement of RxDB sync:**
   - Delete the client RxDB replication layer and server pull/push collection sync endpoints in one cutover (Grocerun ships web + server in a single container).
   - Cleanly drop legacy browser RxDB IndexedDB databases on first load without attempting to migrate un-synced legacy RxDB writes.
7. **Verification baseline & backlog reconciliation:**
   - Fix the pre-existing Playwright E2E baseline failures (login button selector drift after generic OIDC support, fixture setup connection flakiness, collaborative shopping convergence) and add automated unit, integration, and Playwright E2E coverage for offline queueing, reconnect replay, conflict rejection, revocation teardown, and account switching.
   - Update `specs/BACKLOG.md` to mark `GROCERUN-65B, 70, 71, 72, 73, 48, 60` superseded upon completion.

## Out of scope

- New product features from `specs/BACKLOG.md` (`GROCERUN-7` ordering, `GROCERUN-11/32/33` activity feed/notifications, `GROCERUN-13` cross-store catalog, `GROCERUN-14` item photos, `GROCERUN-59` public share links, etc.).
- Full ambient connectivity dot / sync notification center UX (`GROCERUN-3`) or an inspectable per-command outbox drawer.
- Migrating un-synced local writes left inside pre-upgrade browser RxDB IndexedDB databases.
- Native mobile wrappers (Capacitor/Flutter) or push notifications (`GROCERUN-12`).
- Changing the database engine (SQLite remains the server persistence store) or OIDC identity providers.

## Affected areas (initial guess — verified in Step 2)

- `apps/web/src/core/` (replace `rxdb/` with persisted query cache, FIFO outbox, foreground SSE invalidator, PWA registration; extend `auth/` for offline cached-identity tolerance; clean up `lib/useRxQuery.ts`, `lib/useRxMutation.ts`, `diagnostics/`)
- `apps/web/src/features/` (`lists/hooks/`, `stores/hooks/`, `households/hooks/` — 11 hook modules)
- `apps/web/src/routes/` and `apps/web/src/components/` (`resetRxDb` call sites, subtle pending pill, logout pending-edits confirmation)
- `apps/web/vite.config.ts` and `apps/web/package.json` (offline app-shell caching, query/persistence packages, remove RxDB/Dexie sync dependencies)
- `apps/server/src/sync/` (retire collection pull/push handlers; retain/adapt SSE broadcast stream)
- `apps/server/src/` (idempotency handling, single-transaction REST endpoints/read views for lists, stores, catalog, households, dashboard)
- `apps/_shared/dtos/` (remove unused sync-only schemas if superseded; add/align REST read/write DTOs)
- `apps/e2e/` (baseline fixes + offline queue, conflict, revocation, and account-switch E2E tests)
- `specs/BACKLOG.md` (supersede `GROCERUN-65B, 70, 71, 72, 73, 48, 60`) and `docs/` (Step 5 `docs-promote`)

## Acceptance criteria

- **AC-001 (Offline read & PWA cold reload):** Given an authenticated user has opened their household's stores and an active shopping list while online, when the browser goes completely offline and performs a full page reload, then the app boots cleanly from the cached shell and displays the persisted households, stores, active list items, and store catalog without crashing or redirecting to login.
- **AC-002 (Offline item & list-item writes survive reload):** Given a user is viewing an active (`PLANNING` or `SHOPPING`) list while offline, when they toggle items checked/unchecked, change quantities/units, add a new item (including creating a new catalog item in a section), remove an item, or edit catalog item details, then every change appears immediately in the UI, shows the subtle pending indicator, persists across an offline page reload, and replays cleanly in causal order to the server once connectivity returns.
- **AC-003 (Atomic add-item & idempotent replay):** Given a user adds a brand-new item while offline and network connectivity drops mid-replay after the server commits but before the client receives the HTTP response, when the outbox retries that command, then the server returns success without creating duplicate catalog `Item` or `ListItem` rows.
- **AC-004 (Intent-based collaborative convergence):** Given two household members (`Alice` offline, `Bob` online) edit independent fields of the same `ListItem` (e.g., `Alice` checks it off offline while `Bob` updates its quantity online), when `Alice` reconnects and flushes her queued command, then both edits are preserved on the server and both devices converge to the combined state.
- **AC-005 (Real-time foreground convergence without background polling):** Given two household members are online viewing the same active list in foreground tabs, when one mutates the list or its items, then the other tab updates automatically within 2 seconds via server-sent events without manual refresh; when a tab is hidden, no periodic polling or live stream traffic runs in the background, and returning the tab to foreground refreshes state cleanly.
- **AC-006 (Online-only lifecycle & safe trip completion):** Given a user has pending offline item edits on a `SHOPPING` list and taps **Complete Trip**, when the device is online, then all pending edits for that list flush to the server before trip completion executes so no checked items or quantities are lost; if the device is offline or flushing fails within a bounded wait, completion is rejected with a clear error message, the list remains in `SHOPPING`, and all queued edits remain intact.
- **AC-007 (Non-blocking permanent rejection UX):** Given a user queues an offline edit that becomes invalid on the server before reconnect (e.g., another member completed the list, deleted the list/store, or revoked household access), when the outbox replays on reconnect, then the invalid command is dropped without blocking unrelated queued commands, a user-visible toast explains the reason, and the UI reconciles to server truth.
- **AC-008 (Expired-token offline cold boot):** Given an already-authenticated user (who has not explicitly logged out) reopens the app completely offline after their short-lived OIDC access token has expired, when the page loads offline, then the app grants read/queue access to their cached local data rather than locking them out at `/login`; when connectivity returns, token refresh (or re-authentication if refresh fails) runs before queued commands flush to the server.
- **AC-009 (Strict account isolation, logout guard & durable revocation):** Given User A has cached data and/or queued offline edits in the browser:
  - When User A explicitly taps **Log Out** while offline edits are pending, a confirmation dialog warns that unsynced changes will be discarded; upon confirmation (or immediately if no edits are pending), all local cache and outbox entries for User A are wiped.
  - When User B subsequently signs in on the same browser profile, zero data or queued edits from User A are visible or replayed.
  - When User A leaves a household, deletes a household, or is removed from a household (while online or while offline with queued edits for that household), all cached data and queued commands scoped to that household are discarded and never corrupt the revoked household's server data.
- **AC-010 (Clean retirement of RxDB & legacy sync):** Given the cutover is deployed, when inspecting the repository and runtime:
  - No `rxdb` dependency, `apps/web/src/core/rxdb/`, or server `/api/v1/sync/:collection/{pull,push}` endpoints remain.
  - Existing browsers containing legacy `grocerun-*-v9` IndexedDB databases have those legacy databases cleaned up automatically on load without error.
  - Users can still trigger **Clear local cache & resync** from Settings to drop local cache/outbox and refetch fresh state.
- **AC-011 (Long offline recovery without tombstone limits):** Given a browser remains offline for more than 30 days while other household members add, edit, and delete items/lists/stores, when the browser reconnects, then it converges cleanly to current server state without stale-checkpoint failures or manual database resets.
- **AC-012 (Quality gates, E2E suite & backlog reconciliation):** Given the implementation is complete, then:
  - `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` all pass with zero errors.
  - The full local Playwright E2E suite (`./scripts/run-e2e.sh`) passes cleanly (100% green, including fixed baseline tests plus offline queueing, conflict rejection, revocation teardown, and account switching journeys).
  - Production frontend bundle size decreases measurably compared to the pre-pivot baseline (`main-BK4_jGfN.js` `1,085 kB` / `334 kB` gzip) by removing RxDB/sync runtime overhead.
  - `specs/BACKLOG.md` marks `GROCERUN-65B, 70, 71, 72, 73, 48, 60` as superseded by this task.

## Edge cases

- **EC-001 (Sequential dependency inside outbox):** User adds a brand-new item `"Oat Milk"` offline, immediately checks it off offline, and then adjusts its quantity to `2` offline; all three commands must replay in strict order using consistent identifiers so toggle and quantity apply to the newly created list item rather than failing with `404`.
- **EC-002 (Concurrent offline duplicate add):** Alice and Bob both go offline and add `"Milk"` to the same store/list; when both reconnect, both outbox commands succeed without error and merge cleanly onto a single canonical catalog `Item` and `ListItem` (restoring a soft-deleted natural key if one previously existed).
- **EC-003 (Transient 5xx / network blip vs. permanent 4xx):** When a flush attempt hits a network error, `5xx`, or `401` (triggering token refresh), the command stays at the head of the queue and retries with backoff without dropping user work; only permanent `4xx` rejections (`400`, `403`, `404`) drop the command and trigger toast + reconciliation.
- **EC-004 (Stale refetch vs. in-flight/pending outbox):** While offline edits are still queued or flushing for a list, an incoming SSE invalidation or tab-focus refetch must not visually flicker or overwrite the user's optimistic pending state with older server data; once the list's queue drains, server truth takes over cleanly.
- **EC-005 (Remove item added offline before ever syncing):** User adds `"Snacks"` offline and then removes `"Snacks"` before regaining connectivity; replaying (or coalescing) must end with `"Snacks"` absent from the list without error toasts or orphaned active list items.
- **EC-006 (Multi-tab in same browser profile):** Two open tabs logged into the same account share IndexedDB persistence; mutations in Tab 1 must not trigger duplicate concurrent flushes of the same outbox command, and Tab 2 converges via SSE / focus invalidation.
- **EC-007 (Offline rejection of online-only actions):** If a user attempts `Start Shopping`, `Cancel Shopping`, `Complete Trip`, or a `Household`/`Store`/`Section`/`Invitation` mutation while offline, the UI fails fast with a clear network-required error toast and does not silently queue those actions into the outbox.
- **EC-008 (Malformed or corrupted persisted local storage):** If the persisted query cache or outbox in IndexedDB is unreadable or from an incompatible schema version, the app recovers gracefully by clearing the corrupted store and refetching from the server once online rather than white-screening.

## Open questions

None — all scope, UX, auth, cutover, and edge-case questions were resolved during Step 1 grilling. Implementation design choices (packages, exact REST endpoints, idempotency table schema, cache key topology, PWA Workbox strategy, and ordered delivery slices) carry into Step 2 (`plan.md`).
