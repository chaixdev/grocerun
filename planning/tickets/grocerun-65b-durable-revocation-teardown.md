# Ticket: GROCERUN-65B — Durable revocation teardown

**Status:** ready  
**Source:** Plane ticket `GROCERUN-65` (Stage B), playbook [`architecture-simplification-implementation-path.md`](architecture-simplification-implementation-path.md), destroy-on-shrink contract in [`wiki/technical-design/rxdb-sync-protocol.md § Database Lifecycle`](../../wiki/technical-design/rxdb-sync-protocol.md#database-lifecycle)  
**Unblocked by:** `GROCERUN-62` (done), `GROCERUN-69` (done), `GROCERUN-65A` (done)

## Outcome

When a client's authorization scope shrinks — via a `HOUSEHOLD_REMOVED` SSE event, leaving or deleting a household, or receiving `403` on sync pull — the local account-scoped RxDB database is torn down, destroyed, recreated, and re-pulled from the server. Queued offline writes from the revoked scope are discarded rather than replicated as server-side deletes.

## Problem

1. `removeHouseholdSubtreeFromLocalDb()` (`apps/web/src/core/rxdb/database.ts:805-862`) calls `doc.remove()` across `listItems`, `lists`, `items`, `sections`, `stores`, and `households`. Because `item` and `listItem` have `enablePush: true`, local `.remove()` calls replicate as soft-deletes to the server — meaning a member leaving or being removed from a household can accidentally delete shared items for everyone else (Audit Finding C1).
2. `pull.handler` (`apps/web/src/core/rxdb/database.ts:472-477`) currently triggers `invalidateSession()` on `401` but treats `403` as an ordinary error without triggering a durable database reset.
3. `resetRxDb()` (`apps/web/src/core/rxdb/database.ts:192-210`) tears down sync infrastructure, closes the DB, and calls `removeRxDatabase()`, leaving reinitialisation and re-pull to separate caller calls rather than executing a self-contained teardown → destroy → reinitialise → re-pull lifecycle.

## Contract (`rxdb-sync-protocol.md § Database Lifecycle`)

> **Destroy-on-shrink rule:** When the client's authorization scope shrinks, the local RxDB database is destroyed and recreated. All collections re-pull from the server. Queued offline writes from the old scope are discarded. No old data crosses the boundary.

Three reactively detectable triggers (no reset generation counter or server-side reset signal needed):

| Trigger | Detection | Scope | Owner |
|---------|-----------|-------|-------|
| **Account switch** | `getAccountKey()` mismatch → page reload + defensive switch check | Full database | `GROCERUN-69` / `GROCERUN-62` |
| **Membership revocation** | `HOUSEHOLD_REMOVED` SSE, leave/delete household, or `403` on pull | Full database | `GROCERUN-65B` (this ticket) |
| **Token invalidation** | `401` on pull/push after refresh → `invalidateSession()` → `onSessionChange('invalidated')` | Full database | `GROCERUN-69` |

**Invariant:** `cancelAllReplications()` must call `.cancel()` on every replication state before clearing `activeReplications` and closing/destroying the database so no replication promises remain dangling.

## Current Code Pointers

| File | Current state | Required change |
|------|---------------|-----------------|
| `apps/web/src/core/rxdb/database.ts` | `teardownSyncInfrastructure()` (L69–77) calls `cancelAllReplications()` (L79–84). `resetRxDb()` (L192–210) destroys DB without reinitialising/re-pulling. `pull.handler` (L472–477) ignores `403`. `HOUSEHOLD_REMOVED` listener (L779–790) calls `removeHouseholdSubtreeFromLocalDb()`. `removeHouseholdSubtreeFromLocalDb()` (L805–862) calls `doc.remove()`. | Make `resetRxDb()` run `teardownSyncInfrastructure()` → destroy DB → reinitialise → re-pull all collections; ensure `cancelAllReplications()` calls `.cancel()` on each state before clearing; handle `403` on pull with durable reset (guarded against re-entrant loops); route `HOUSEHOLD_REMOVED` to full DB reset; delete `removeHouseholdSubtreeFromLocalDb()` (and unused `householdReplicationState`). |
| `apps/web/src/core/rxdb/household-cleanup.ts` | `refreshAfterHouseholdChange()` (L5–10) calls `resetRxDb()`, `resyncHouseholds()`, `resyncStores()`, `getRxDb()`. `cleanupAfterLeaveHousehold()` (L13–17) calls `removeHouseholdSubtreeFromLocalDb(householdId)`. | Replace `cleanupAfterLeaveHousehold()`'s subtree removal with full DB reset (`resetRxDb()`), keeping household/store resync clean without `doc.remove()`. |
| `apps/web/src/features/households/hooks/useInvitations.ts` | `useLeaveHousehold` (L121–132) calls `await cleanupAfterLeaveHousehold(householdId)` on success. | Keep hook wired to updated `cleanupAfterLeaveHousehold()` (verify no stale `householdId` assumption remains). |
| `apps/web/src/features/households/hooks/useHouseholds.ts` | `useDeleteHousehold` (L88–101) imports and calls `await removeHouseholdSubtreeFromLocalDb(id)` directly (L94). | Replace direct `removeHouseholdSubtreeFromLocalDb(id)` call with full DB reset via `household-cleanup.ts`. |
| `apps/web/src/components/error-boundary.tsx`, `apps/web/src/components/settings-form.tsx`, `apps/web/src/routes/lists.tsx`, `apps/web/src/routes/stores.tsx` | Call `await resetRxDb()` for manual/error recovery. | Verify callers remain compatible once `resetRxDb()` reinitialises and re-pulls internally. |

## Deliverables

1. **`resetRxDb()` full lifecycle:** `teardownSyncInfrastructure()` → close & `removeRxDatabase()` → reinitialise (`getRxDb()`) → re-pull all 6 collections (`resyncAll()`).
2. **`cancelAllReplications()` invariant:** Confirm `.cancel()` is invoked on every replication state in `activeReplications` before `activeReplications.length = 0` (and await/settle cleanly before closing the database).
3. **Replace `removeHouseholdSubtreeFromLocalDb()` everywhere:**
   - `HOUSEHOLD_REMOVED` SSE event handler in `database.ts`
   - `cleanupAfterLeaveHousehold()` in `household-cleanup.ts` (called by `useLeaveHousehold` in `useInvitations.ts`)
   - `useDeleteHousehold()` in `useHouseholds.ts`
   - Remove `removeHouseholdSubtreeFromLocalDb()` and unused `householdReplicationState` once zero callers remain.
4. **`403` pull revocation handling:** When `pull.handler` receives `403`, trigger a durable full database reset (with a single-flight / re-entrancy guard so persistent `403` responses cannot spin).

## Non-Goals

- Account-scoped database naming (`grocerun-{accountKey}-v9`) — already delivered in `GROCERUN-62`.
- Orphaned IndexedDB database cleanup across abandoned accounts — deferred to `GROCERUN-66` / follow-up.
- Reworking SSE watchdog, reconnect loops, or 5s polling fallback — owned by `GROCERUN-48`.
- Server sync policy consolidation — owned by `GROCERUN-71`.

## Test Strategy

- **Web unit tests (`apps/web/src/core/rxdb/__tests__/`):**
  - `resetRxDb()` calls `teardownSyncInfrastructure()`, invokes `.cancel()` on each replication state before clearing `activeReplications`, removes the DB, reinitialises, and triggers re-pull across all collections.
  - `HOUSEHOLD_REMOVED` SSE event triggers full DB reset and never calls `doc.remove()` on `item` or `listItem`.
  - `cleanupAfterLeaveHousehold()` / `useLeaveHousehold` / `useDeleteHousehold` trigger full DB reset without emitting push deletes.
  - `403` pull response triggers durable reset once (guarded against reset loops).
- **Server integration tests:** Run existing suite to confirm no regressions (no server changes expected).
- **Browser E2E (`apps/e2e/`):** Verify a user removed from a household (including with offline queued edits) cannot propagate deletes to remaining members and sees only authorized data after reset/re-pull (coordinating final matrix coverage with `GROCERUN-67`).
