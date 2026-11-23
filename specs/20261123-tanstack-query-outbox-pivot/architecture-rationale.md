# Architecture Rationale: TanStack Query + Persistent Cache + FIFO Command Outbox

> **Context document** for `specs/20261123-tanstack-query-outbox-pivot/`. Captures the pre-spec architectural evaluation, diagrams, feature-by-feature mapping, `specs/BACKLOG.md` impact analysis, and codebase blast-radius audit conducted on 2026-11-23.

---

## 1. Diagnosis: Why RxDB Is Overkill for Grocerun

Grocerun already discovered its true domain boundary in `GRO-ADR-007` and `GROCERUN-64`:

- **4 of 6 entities (`Household`, `Store`, `Section`, `List`) are server-authoritative.** Users manage them via REST endpoints and only pull snapshots into RxDB.
- **Only 2 entities (`Item`, `ListItem`) actually mutate offline-first** — essentially: *"I'm in a grocery aisle with flaky cellular signal; let me check off items, tweak quantities, and add/remove items without blocking."*

Yet because Grocerun uses RxDB for *reading* everything and *replicating* two collections, the codebase pays **100% of the distributed database tax**:

1. **Split-brain write paths:** `Item` and `ListItem` are mutated via two completely separate server paths — REST (`ListsService`, `ItemsService`) and Sync Push (`item-sync.ts`, `list-item-sync.ts`, `sync.service.ts`) — which must stay identically guarded (`LIST_COMPLETED`, `MEMBERSHIP_REVOKED`, restore-on-create, `deleted: false`).
2. **No cross-collection client transactions:** In `apps/web/src/features/lists/hooks/useAddItem.ts:64-110`, adding a new item performs two unbundled IndexedDB writes (`db.items.insert` then `db.listItems.insert`). Any failure or partial push between them relies on eventual reconciliation.
3. **Document-level conflict false positives:** RxDB push compares `assumedMasterState.updatedAt` for the *whole row*. If Alice toggles `isChecked = true` offline while Bob edits `quantity = 3` online, both touched independent fields of the same `ListItem` — yet document-level sync rejects Alice's write as `CONCURRENT_EDIT`.
4. **Heavy client & server sync machinery:** `apps/web/src/core/rxdb/database.ts` (862 lines), `schema.ts`, `household-cleanup.ts`, `apps/server/src/sync/*` (15 files), checkpoint pagination `(updatedAt, id)`, `TOMBSTONE_WINDOW_MS` (30d/15d), schema migrations (`v9`), and the `GROCERUN-65B..73` hardening backlog all exist to keep a local replica database consistent with a server database.

**The core insight:** Grocerun is **not** a peer-to-peer CRDT document editor. It is a **server-authoritative transactional app that needs offline-tolerant reads and queued user actions**.

---

## 2. Target Architecture: TanStack Query + Persistent Cache + FIFO Outbox

Instead of mirroring server tables into a client-side NoSQL database (RxDB) and syncing row states back and forth, reads and writes split cleanly (**CQRS-lite**):

- **Reads = TanStack Query + IndexedDB Cache Persistence:** Standard REST `GET` endpoints cached by `@tanstack/react-query` and persisted to IndexedDB (`idb-keyval` / single KV store) keyed by `accountKey` (`grocerun-rq-{accountKey}-v1`).
- **Writes = Optimistic Cache Patch + Persistent FIFO Command Outbox:** Offline-capable user actions (`TOGGLE_ITEM`, `UPDATE_QUANTITY`, `ADD_ITEM`, `REMOVE_ITEM`, `UPDATE_ITEM`) update the TanStack Query cache immediately in memory (and persist that snapshot), append a typed **intent command** to an IndexedDB `outbox` queue, and flush commands sequentially in FIFO order to the **existing REST API** whenever connectivity exists.
- **Multi-user convergence = Existing SSE stream → `queryClient.invalidateQueries()`:** `SseBroadcastService` stays almost unchanged. Instead of poking 6 RxDB pull `Subject`s, an incoming SSE event invalidates the affected TanStack Query keys.

### System Architecture Diagram

```text
+-----------------------------------------------------------------------------------+
|                                  WEB CLIENT (Vite SPA)                            |
|                                                                                   |
|  +----------------------+                                                         |
|  |   React Components   |                                                         |
|  +----------+-----------+                                                         |
|             |                                                                     |
|      Reads  |  Writes (mutations)                                                 |
|             v                                                                     |
|  +----------+-----------+       optimistic patch        +----------------------+  |
|  |   TanStack Query     |<------------------------------+  useOutboxMutation   |  |
|  |   QueryClient Cache  |                               +----------+-----------+  |
|  +----------+-----------+                                          |              |
|             ^                                                      | enqueue cmd  |
|             | hydrate / persist                                    v              |
|             v                                           +----------+-----------+  |
|  +----------+-----------+                               |   FIFO Outbox Queue  |  |
|  |  IndexedDB KV Store  |                               |  (IndexedDB table)   |  |
|  |  rq-{accountKey}-v1  |                               | scoped: accountKey   |  |
|  +----------------------+                               +----------+-----------+  |
|             ^                                                      |              |
|             | invalidateQueries(keys)                              | flush 1-by-1 |
|             |                                                      | (Bearer JWT  |
|  +----------+-----------+                                          |  + IdempKey) |
|  |   SSE EventSource    |                                          |              |
|  |  (15s heartbeat /    |                                          |              |
|  |   20s watchdog)      |                                          |              |
|  +----------+-----------+                                          |              |
+-------------|------------------------------------------------------|--------------+
              | text/event-stream                                    | HTTPS REST
              | (SYNC_CHANGED, HOUSEHOLD_REMOVED)                    v (GET / POST / PATCH / DELETE)
+-------------|------------------------------------------------------|--------------+
|             |                    NESTJS SERVER                     |              |
|  +----------+-----------+                               +----------+-----------+  |
|  |  SseBroadcastService |<------ notifyChanged() -------+  Domain Controllers  |  |
|  |  (Map<userId, Res>)  |                               |  & Services          |  |
|  +----------------------+                               |  (Lists, Items,      |  |
|                                                         |   Stores, Households)|  |
|                                                         +----------+-----------+  |
|                                                                    |              |
|                                                                    v              |
|                                                         +----------+-----------+  |
|                                                         | Prisma $transaction  |  |
|                                                         |   + AccessService    |  |
|                                                         |   + SQLite           |  |
|                                                         +----------------------+  |
+-----------------------------------------------------------------------------------+
```

---

## 3. Core Flows & State Machine

### A. Offline Grocery Aisle Flow (Enqueue → Optimistic UI → Reconnect Flush)

```text
User (Store Aisle)       React + TQ Cache          IDB Outbox (FIFO)        Outbox Flusher         NestJS REST API
       |                        |                         |                       |                       |
       |-- tap check "Milk" --->|                         |                       |                       |
       |                        |-- optimistic patch ---->|                       |                       |
       |                        |   setQueryData(['list', |                       |                       |
       |                        |   id], isChecked=true)  |                       |                       |
       |                        |   + persist TQ to IDB   |                       |                       |
       |<-- instant green UI ---|                         |                       |                       |
       |                        |-- enqueue command ----------------------------->|                       |
       |                        |   { seq: 1,             |                       |                       |
       |                        |     idempKey: "cmd_a1", |                       |                       |
       |                        |     type: "TOGGLE_ITEM",|                       |                       |
       |                        |     payload: {...} }    |                       |                       |
       |                                                  |                       |-- POST /toggle ------>|
       |                                                  |                       |   (no signal / net    |
       |                                                  |                       |<-- NetworkError ------|
       |                                                  |<-- status: RETRY_WAIT |                       |
       |                                                  |                       |                       |
       |-- add "Bread" (new) -->|                         |                       |                       |
       |   (client IDs: c1, c2) |-- optimistic insert --->|                       |                       |
       |<-- "Bread" appears ----|-- enqueue { seq: 2, ADD_ITEM, clientItemId: c1, clientListItemId: c2 }  |
       |                        |                         |                       |                       |
       |       ... user reaches checkout, cellular returns (`online` event / timer / focus) ...           |
       |                                                  |                       |                       |
       |                                                  |-- pop seq 1 --------->|-- POST /toggle ------>|
       |                                                  |                       |   Idempotency-Key:    |
       |                                                  |                       |     cmd_a1            |
       |                                                  |                       |<-- 200 OK ------------|
       |                                                  |<-- delete seq 1 ------|                       |
       |                                                  |-- pop seq 2 --------->|-- POST /items/add --->|
       |                                                  |                       |   (atomic $transaction|
       |                                                  |                       |    creates Item +     |
       |                                                  |                       |    ListItem w/ c1,c2) |
       |                                                  |                       |<-- 200 OK ------------|
       |                                                  |<-- delete seq 2 ------|                       |
       |                        |<-- invalidateQueries(['list', id], ['items']) --|                       |
       |                        |---------- GET /lists/:id (server truth) ------------------------------->|
       |<-- converged UI -------|<--------- 200 fresh server snapshot ------------------------------------|
```

### B. Multi-Device Collaborative Shopping (Intent-Based Merging)

```text
Alice (Offline)                     Server (SQLite + SSE)                     Bob (Online)
      |                                       |                                     |
      |-- TOGGLE_ITEM(listItem=X,             |                                     |
      |     isChecked=true)                   |<-- PATCH /quantity(listItem=X, qty=3)
      |   [queued in Alice's outbox]          |-- Prisma update (qty=3) ----------->| 200 OK
      |                                       |-- SSE: SYNC_CHANGED(['list']) ----->| (refetch)
      |                                       |                                     |
      |   ... Alice regains signal ...        |                                     |
      |-- flush POST /toggle(X, true) ------->|                                     |
      |                                       |-- Prisma update (isChecked=true)    |
      |<-- 200 OK ----------------------------|   (does NOT overwrite qty=3!)       |
      |-- invalidateQueries(['list']) ------->|                                     |
      |<-- GET /lists/:id (qty=3, checked) ---|-- SSE: SYNC_CHANGED(['list']) ----->|
      |                                       |                                     |-- GET /lists/:id
```

### C. Outbox Command State Machine

```text
                     +-------------------+
                     |      PENDING      |
                     +---------+---------+
                               |
                online & head-of-FIFO lock acquired
                               |
                               v
                     +-------------------+
            +------->|     IN_FLIGHT     |--------+
            |        +----+----+---------+        |
            |             |    |                  |
   backoff  |     network/|    | 2xx OK           | 4xx permanent rejection
   timer /  |     5xx /   |    | (or idemp        | (400 LIST_COMPLETED,
   online   |     401->   |    |  replay hit)     |  403 MEMBERSHIP_REVOKED,
   event    |     refresh |    v                  |  404 NOT_FOUND)
            |             |  +-----------+        |
            |             |  | SUCCEEDED |        v
     +------+------+      |  | (delete)  |   +----+-------------------+
     | RETRY_WAIT  |<-----+  +-----------+   |   REJECTED_CONFLICT    |
     +-------------+                         | - drop cmd from queue  |
                                             | - show toast explaining|
                                             |   e.g. "List completed"|
                                             | - invalidateQueries()  |
                                             |   so UI snaps to truth |
                                             +------------------------+
```

---

## 4. What It Solves vs. Current RxDB Architecture

| Pain Point in Current RxDB Design | How TanStack Query + Outbox Solves It |
|---|---|
| **Split-brain REST vs. RxDB sync** | One write path: REST Controllers/Services + Zod DTOs + `AccessService`. Zero duplicate business logic in `sync/collections/*`. |
| **862-line `database.ts` + 15 server sync files** | Replaced by a small FIFO outbox + TQ persister + server `Idempotency-Key` guard. |
| **Non-transactional `useAddItem` (2-step write)** | `ADD_ITEM` is one command in the outbox, executed in one `prisma.$transaction` on the server. |
| **Whole-document conflict false rejections** | Commands carry user *intent* (`TOGGLE_ITEM` vs `UPDATE_QUANTITY`), merging orthogonal edits cleanly. |
| **Tombstone retention window (`15d`/`30d`) & rebase (`GROCERUN-68`)** | Eliminated. Queries fetch live `deleted: false` snapshots; devices offline for months simply refetch current truth. |
| **Durable revocation (`GROCERUN-65B`) & account switch (`GROCERUN-62`)** | On `HOUSEHOLD_REMOVED`: drop queued outbox commands for that `householdId` and `removeQueries(...)`. On logout/account switch: `queryClient.clear()` + wipe account IDB keys. |
| **Duplicate 401 refresh & polling loops** | Single `apiFetch` client handles Bearer + 401 `refreshAccessToken()`. |

---

## 5. Feature-by-Feature & `specs/BACKLOG.md` Impact Analysis

### Why RxDB Forces a Two-World Split on Future Product Features

```text
CURRENT (RxDB Replica): Future features force a fractured frontend
==================================================================================
  Active Lists / Items  ---> RxDB + Dexie schemas + v9->v10 migrations + Sync Push
  History / Calendar    ---> Can't replicate years of old trips -> separate REST!
  Public /share/:token  ---> No OIDC accountKey for RxDB       -> separate REST!
  Notifications (#11)   ---> Add 7th RxDB collection OR...      -> separate REST!
  Item Photos (#14)     ---> JSON sync can't carry Blobs        -> Dexie blob + REST!
  DnD Reorder (#7)      ---> Avoid row-by-row push spam         -> separate REST!


PROPOSED (TanStack Query + Outbox): Every feature lands in one unified pipeline
==================================================================================
  Active Lists / Items  ---+
  History / Calendar    ---+
  Public /share/:token  ---+--> TanStack Query (IDB persisted) + SSE invalidate
  Notifications (#11)   ---+
  Item Photos (#14)     ---+--> Outbox Commands (supports JSON + Blob multipart)
  DnD Reorder / Bulk    ---+    + Atomic Server Transactions (1 command = 1 tx)
```

### Current Features Mapping

| Current Feature / Module | Current Implementation | TanStack Query + Outbox Equivalent |
|---|---|---|
| **Auth (`@/core/auth`, `oidc-spa`, `token-cache.ts`)** | `getAccessToken()`, `refreshAccessToken()`, bounded fallback cache | Unchanged — `apiFetch` & `EventSource` use the same `@/core/auth` facade. |
| **Stores / Households / Sections / Invitations** | REST mutation → `resyncXxx()` → RxDB pull → `useRxQuery` | `useQuery` (persisted in IDB) + `useMutation` → `invalidateQueries`. |
| **Shopping List Reads (`ListDetail`, `Dashboard`)** | 4 separate `useRxQuery` subscriptions joined in JS (`useListQueries.ts`) | Typed query views (`['lists', listId]`, `['dashboard']`) persisted to IDB. |
| **Toggle / Quantity / Remove (`useRxMutation`)** | `doc.incrementalPatch()` / `doc.remove()` → RxDB push | `useOutboxMutation`: `setQueryData` (optimistic) + enqueue command → sequential flush. |
| **Add Item (`useAddItem`)** | 2-step RxDB insert (`items` then `listItems`) | `ADD_ITEM` command + client-generated `cuid2` IDs → single atomic server `$transaction`. |
| **List Lifecycle (`startShopping`, `cancelShopping`, `completeList`)** | REST POST → `resyncLists()` (`GRO-FR-002`) | Standard online `useMutation` (draining pending list outbox commands first before `completeList`). |
| **Real-Time Multi-User Sync (`SseBroadcastService`)** | `SYNC_CHANGED { collections }` → RxDB pull `Subject` | `SYNC_CHANGED` → `queryClient.invalidateQueries(...)` for matching keys. |
| **Offline Cold App Launch** | Currently missing (`vite-plugin-pwa` needed) | Still requires `vite-plugin-pwa` (Workbox precaches JS/CSS shell; IDB persists TQ data). |

### Impact on `specs/BACKLOG.md`

- **Tickets Rendered Obsolete / Replaced:** `GROCERUN-65B`, `GROCERUN-70`, `GROCERUN-71`, `GROCERUN-72`, `GROCERUN-73`, `GROCERUN-48`, `GROCERUN-60`.
- **Product Tickets Made Much Easier:**
  - `GROCERUN-7` (Per-store & section item ordering): no Dexie `v10` migration; `REORDER_ITEMS` is one batch outbox command.
  - `GROCERUN-11 / 32 / 33` (Household activity feed & notification bell): `useInfiniteQuery` + SSE invalidation instead of a 7th RxDB collection.
  - `GROCERUN-14` (Item photos): binary `Blob` stored in the same IndexedDB outbox queue and uploaded via multipart REST.
  - `GROCERUN-13` (Per-household shared catalog across stores): no browser Dexie schema/index migrations.
  - `GROCERUN-22 / 27 / 20` (Bulk actions, off-list prompt, roll-over): 1 atomic REST transaction + 1 optimistic cache update.
  - `GROCERUN-26 / 28 / 19 / 21` (History, calendar, buy again, frequency filters): lazy `useQuery` pages instead of pulling multi-year history into IndexedDB on login.
  - `GROCERUN-59` (Zero-auth public sharing `/share/:token`): public queries work without needing an authenticated RxDB `accountKey`.
- **One Deliberate Requirement (`GROCERUN-16/17/18` Offline Catalog Search):** Prefetch & persist `['stores', storeId, 'catalog']` (`gcTime: Infinity`) so offline item lookup/fuzzy search runs over cached catalog JSON in memory.

---

## 6. Subtle Engineering Details Required for Correctness

1. **Idempotency Keys (Mandatory):** Commands carry `Idempotency-Key: <cuid2>` backed by a server `ProcessedCommand` table (or client-generated PKs + upsert/conflict-safe handlers) so flaky-network retries never duplicate writes.
2. **Strict Sequential Flush (Head-of-Line FIFO):** Flush commands one-by-one (never `Promise.all`) so `ADD_ITEM(id=X)` always commits before `TOGGLE_ITEM(listItemId=X)`.
3. **Prevent Stale Refetch Overwriting Pending Outbox State:** Either pause query refetches for a list while its outbox has pending commands (invalidating once empty) or project pending outbox patches in `select`.
4. **Persist Optimistic Cache Across Offline Reloads:** Combine `networkMode: 'offlineFirst'`, `gcTime: Infinity` (or multi-day), and `persistQueryClient` so offline toggles survive tab reloads.
5. **Non-Blocking 4xx Rejection Handling:** Never retry `400`/`403`/`404` forever; drop the rejected command (`REJECTED_CONFLICT`), notify the user via toast, and invalidate the query so UI converges to server truth.

---

## 7. Codebase Blast-Radius Audit (2026-11-23 Baseline)

1. **Frontend (`apps/web/src/`) — 17 files import `@/core/rxdb`, `useRxQuery`, or `useRxMutation`:**
   - **4 shell/UI files (only `resetRxDb`):** `routes/lists.tsx`, `routes/stores.tsx`, `components/error-boundary.tsx`, `components/settings-form.tsx`.
   - **2 core helpers:** `core/lib/useRxQuery.ts`, `core/lib/useRxMutation.ts`.
   - **11 feature hook files:** `useStore.ts`, `useSections.ts`, `useStoreDirectory.ts`, `useHouseholds.ts`, `useInvitations.ts`, `useDashboard.ts`, `useListQueries.ts`, `useLists.ts`, `useAddItem.ts`, `useItems.ts`, `data-access.ts`.
   - All React UI components (`ListEditor`, `ListItemRow`, `TripSummary`, pages, dialogs) are already insulated behind those 11 hooks.
2. **Backend (`apps/server/src/`):** Domain controllers/services already implement REST endpoints; `apps/server/src/sync/` (15 files, except `sse-broadcast.service.ts` + stream endpoint) becomes removable.
3. **Pre-pivot E2E Baseline (`./scripts/run-e2e.sh` on 2026-11-23):**
   - `8 passed, 8 failed` (`16` total): 6 alternating `read ECONNRESET` errors in `seedPlaywrightFixtures` (`test-auth.ts:141`), 1 collaborative shopping sync timeout (`shopping-journey.spec.ts:225`), and 1 stale selector `'Sign in with Google'` (`smoke.spec.ts:20`, after `GROCERUN-39`).
