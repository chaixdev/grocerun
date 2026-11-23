# Sync & Concurrency (Track B)

## Local-First vs Server-Authoritative Split

- **SYNC-01** Only `item` and `listItem` are local-first push-enabled collections; `household`, `store`, `section`, and `list` are pull-only and mutate solely via REST (`enablePush: false` on client, no-op `[]` on server push).
- **SYNC-02** Never mix REST mutations for shopping-mode `listItem` state (`isChecked`, `quantity`, `purchasedQuantity`, item removal) — those go through `useRxMutation` → local RxDB → push replication.

## Replication & Checkpoints

- **SYNC-03** Keep explicit per-collection `startXReplication` + `resyncX` functions in `apps/web/src/core/rxdb/database.ts`. Never unify them into a generic factory (reverted in Milestone 7 after causing a request storm).
- **SYNC-04** Pull pagination must use deterministic `(updatedAt, id)` composite checkpoints via `pullByAccess()` (`apps/server/src/sync/sync-helpers.ts`).
- **SYNC-05** Push timestamps are server-authoritative (`GROCERUN-63`): the server assigns `updatedAt` on write and validates `assumedMasterState` against the canonical row.
- **SYNC-06** Respect the 15-day tombstone retention window (`GROCERUN-68`): stale checkpoints older than the window trigger forced client rebase/re-pull rather than silently missing deletions.

## Access, Revocation & Multi-Tab Lifecycle

- **SYNC-07** On push, verify membership/access against canonical server entities (`verifyStoreAccess` on the target list/store — never trust client-supplied parent IDs alone) and block writes to `COMPLETED` lists with `LIST_COMPLETED` tombstone conflicts.
- **SYNC-08** Account isolation (`GROCERUN-62`): RxDB databases are account-scoped (`grocerun-{accountKey}-v9` via `accountScopedDbName()`); account changes tear down the prior DB before opening the new one.
- **SYNC-09** Membership revocation (`HOUSEHOLD_REMOVED` SSE + pull detection) must clean up the revoked household subtree locally without leaving stale data visible.
- **SYNC-10** SSE (`SseSyncBroadcastService` → `SseBroadcastService`) emits scoped `SYNC_CHANGED` collection lists so clients resync only affected collections. Polling fallback (`5s`) stops when SSE is open and must not thrash hidden tabs or retry endlessly without backoff on fatal auth errors.

## Idempotency

- **SYNC-11** Push handlers and `completeList` / `startShopping` transitions must remain idempotent under retried requests and duplicate local creates (`DUPLICATE` canonical resolution / restore-on-create).
