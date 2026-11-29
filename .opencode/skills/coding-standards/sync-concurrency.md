# Sync & Concurrency (Track B)

## Single Authority & Offline Split

- **SYNC-01** REST is the only write authority. Reads come from the persisted, account-scoped TanStack Query v5 cache; there is no client database replica and no collection pull/push endpoint (`apps/server/src/sync/` contains only the SSE stream).
- **SYNC-02** Only `Item` and `ListItem` are offline-capable: `ADD_ITEM`, `TOGGLE_ITEM`, `UPDATE_QUANTITY`, `REMOVE_ITEM`, and `UPDATE_ITEM` enqueue an outbox command. List lifecycle (`Start Shopping`, `Cancel Shopping`, `Complete Trip`) and administrative mutations (`Household`, `Store`, `Section`, `Invitation`, `User`) are online-only and must be wrapped in `requireOnline()` (`apps/web/src/core/query/network-status.ts`).

## Query Cache & Overlay

- **SYNC-03** Never write optimistic server data into the query cache. The cache stores raw server truth; pending edits are projected on read with `applyOutboxOverlay()` / `applyCatalogOverlay()` (pure functions in `apps/web/src/core/outbox/overlay.ts`). Keep the `select`/`useMemo` projection; do not replace server rows via `setQueryData` for pending commands.
- **SYNC-04** Build every query key from `queryKeys` (`apps/web/src/core/query/query-keys.ts`). Broad roots intentionally cover nested detail keys; invalidate the root, not a hand-built key.
- **SYNC-05** Account-scope all persistence. The query cache is `grocerun-tq-cache-{accountKey}` and the outbox is `grocerun-outbox-{accountKey}-v1`; providers are keyed by `accountKey` so account switches cannot hydrate another user's data. Never persist mutations in the query cache (`shouldDehydrateMutation` stays `false`).

## Outbox Replay

- **SYNC-06** Enqueue through `useEnqueueCommand()` or the engine, never by writing IndexedDB directly. Every list-item command must carry `listId` and `householdId` (resolved from cached list detail) so revocation can purge the correct scope.
- **SYNC-07** Send `Idempotency-Key` (the command ID) on every outbox request. Server idempotency lives in `IdempotencyService` + `ProcessedCommand`; only 2xx responses are persisted, so 4xx/5xx retries are never poisoned.
- **SYNC-08** Replay is FIFO, one command at a time. A successful `ADD_ITEM` must remap any canonical server IDs returned in the response across the remaining queue (`completeCommand(id, remap)`), or queued `TOGGLE_ITEM`/`UPDATE_QUANTITY`/`REMOVE_ITEM` commands will 404.
- **SYNC-09** Classify flush failures: network / `5xx` / `401` / `408` / `429` keep the head command and back off exponentially (1 s → 30 s); any other `4xx` drops only that command, shows a toast, and invalidates affected queries. `HOUSEHOLD_ACCESS_REVOKED` / `MEMBERSHIP_REVOKED` purges the whole household/list scope in one step.
- **SYNC-10** `Complete Trip` must call `drainOutboxForList(listId, timeoutMs)` first and refuse completion on `offline` or `timeout`, leaving queued edits intact. Never POST `/complete` while pending commands for that list remain.

## Multi-Tab, Revocation & SSE

- **SYNC-11** Preserve the flush lock (`apps/web/src/core/outbox/lock.ts`): Web Locks with a renewed `localStorage` lease fallback. Never allow two tabs to replay the same command concurrently.
- **SYNC-12** SSE is foreground-only: close the `EventSource` on `document.hidden`, reconnect and invalidate on visibility/online, keep the 20 s watchdog, and never add background polling. Map `SYNC_CHANGED` collections through `invalidateSyncCollections()`.
- **SYNC-13** `HOUSEHOLD_REMOVED` must both purge the household's cached queries (`purgeHouseholdQueries()`) and drop its queued outbox commands (`purgeHouseholdFromOutbox()`). Revoked data must never render from cache or replay.

## Server Read Rules

- **SYNC-14** Soft-deleted rows must not leak into counts or lists: `_count.items` selects `{ where: { deleted: false } }` (see `ListsService.getLists` and `HouseholdOverviewService`). Any new aggregate over a soft-delete model must filter `deleted: false` (`DATA-01`).
