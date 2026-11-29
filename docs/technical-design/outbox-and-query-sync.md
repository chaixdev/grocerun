# Outbox and Query Sync

## Purpose

Grocerun has a single write authority: the NestJS REST API backed by Prisma/SQLite.
The web client keeps two account-scoped IndexedDB stores instead of a replicating
database:

- a **persisted TanStack Query v5 cache** for every server read, and
- a **FIFO command outbox** for the five offline-tolerant `Item` / `ListItem`
  mutations.

Pending commands are projected onto cached server data with a **pure `select`
overlay**, so an optimistic edit is visible immediately without ever overwriting
server truth in the cache. This document describes the cache, the outbox, the
overlay, the server-side idempotency contract, and how the pieces converge.

It replaces the retired RxDB pull/push protocol. Offline boot and app-shell
caching are covered in [`offline-persistence.md`](./offline-persistence.md);
foreground invalidation is covered in
[`sse-resync-broadcast.md`](./sse-resync-broadcast.md).

## Scope and Non-Goals

### In scope

- `QueryClient` defaults and the per-account persisted cache
  (`apps/web/src/core/query/`).
- The account-scoped FIFO outbox store, flusher, multi-tab lock, canonical ID
  remapping, `drainOutboxForList`, and `purgeHouseholdFromOutbox`
  (`apps/web/src/core/outbox/`).
- The pure `applyOutboxOverlay` / `applyCatalogOverlay` projections.
- Server idempotency via `ProcessedCommand` and `IdempotencyService`, plus the
  idempotent add/remove REST contracts (`apps/server/src/shared/idempotency.service.ts`,
  `apps/server/src/lists/lists.service.ts`).

### Out of scope / non-goals

- **Offline app-shell boot** — Workbox precaching, legacy IndexedDB cleanup, and
  auth durability are in [`offline-persistence.md`](./offline-persistence.md) and
  [`auth-restoration.md`](./auth-restoration.md).
- **SSE transport details** — connection registry, heartbeats, and event payloads
  are in [`sse-resync-broadcast.md`](./sse-resync-broadcast.md).
- **Online-only lifecycle and admin mutations** — `Start Shopping`,
  `Cancel Shopping`, `Complete Trip`, and `Household`/`Store`/`Section`/
  `Invitation` writes never enter the outbox; they call REST directly guarded by
  `requireOnline()`.
- **An inspectable per-command outbox drawer** — deliberately deferred. The UI
  only exposes the aggregate `"N changes pending"` pill.

## Architecture

```plantuml
@startuml
package "Web Client" {
  [Feature hooks\nuseQuery + useMutation] as Hooks
  [Pure select overlay\napplyOutboxOverlay / applyCatalogOverlay] as Overlay
  [Persisted TQ cache\ngrocerun-tq-cache-{accountKey}] as Cache
  [FIFO outbox\ngrocerun-outbox-{accountKey}-v1] as Outbox
  [Outbox flusher\n1-by-1 + Idempotency-Key] as Flusher
  [Multi-tab lock\nWeb Locks / localStorage lease] as Lock
  [Foreground SSE invalidator] as SSE
}

package "NestJS Server" {
  [REST controllers\nLists / Items / Stores / ...] as REST
  [IdempotencyService\nProcessedCommand] as Idem
  [SseBroadcastService] as Broadcast
  [Prisma -> SQLite] as DB
}

Hooks --> Cache : useQuery
Hooks --> Outbox : enqueue offline item commands
Outbox --> Overlay : pending command list
Cache --> Overlay : raw server data
Overlay --> Hooks : projected data
Flusher --> Outbox : read head
Flusher --> Lock : single-writer
Flusher --> REST : POST/PATCH/DELETE + Idempotency-Key
REST --> Idem : inside $transaction
Idem --> DB
REST --> Broadcast : SYNC_CHANGED
SSE --> Cache : invalidateQueries
SSE --> Outbox : purgeHouseholdFromOutbox
@enduml
```

## Persisted Query Cache

### Client defaults

`createAppQueryClient()` (`apps/web/src/core/query/query-client.ts:18-32`) sets:

| Option | Value | Rationale |
|---|---|---|
| `queries.networkMode` | `offlineFirst` | Resolve cached reads when the network is absent. |
| `queries.staleTime` | `30_000` ms | Avoid refetch storms while converging quickly. |
| `queries.gcTime` | 7 days | Keep visited lists readable across typical offline sessions. |
| `mutations.networkMode` | `offlineFirst` | Online-only hooks still assert connectivity themselves. |
| `mutations.retry` | `false` | Durable retry belongs to the outbox, not React Query. |

`shouldDehydrateMutation()` returns `false`
(`query-client.ts:34-37`): mutations are never persisted in the query cache, so
the outbox is the only durable write queue.

### Account-scoped persistence

`AccountQueryCache` (`apps/web/src/routes/__root.tsx:292-322`) mounts one
`PersistQueryClientProvider` per `accountKey`, so switching accounts cannot
hydrate another user's cache. `createAccountPersister()`
(`apps/web/src/core/query/persister.ts:60-105`) stores the dehydrated client in
IndexedDB via `idb-keyval` under:

| Aspect | Value |
|---|---|
| Database | `grocerun-tq-cache-{accountKey}` (`persister.ts:17-25`) |
| Object store | `query-cache` (`persister.ts:33-40`) |
| Entry key | `cache` (`persister.ts:18`) |
| Buster | `QUERY_CACHE_BUSTER` = `VITE_BUILD_TIME` (`persister.ts:20-21`) |
| Max age | `QUERY_CACHE_MAX_AGE_MS` = 30 days (`query-client.ts:16`, `persister.ts:96-99`) |

`restoreClient()` validates the persisted shape and discards anything corrupt or
incompatible (`persister.ts:80-102`), which turns a damaged store into a cache
miss rather than a white screen. Entries older than the 30-day bound are also
discarded so a browser that stayed offline for longer than the bound refetches
current server truth instead of relying on tombstones.

### Query key tree

`queryKeys` (`apps/web/src/core/query/query-keys.ts:13-37`) roots every key at
`['grocerun']`. Detail keys are nested under broad roots (`lists` →
`lists/detail/{id}`), so an invalidation or purge can address a whole family.
`invalidateSyncCollections()` (`query-keys.ts:80-88`) maps a server
`SYNC_CHANGED` collection list to those roots, and `purgeHouseholdQueries()`
(`query-keys.ts:100-181`) removes the household, its stores, and every derived
catalog/section/list cache.

## Command Outbox

### Command model

Every offline-tolerant mutation is one immutable command
(`apps/web/src/core/outbox/types.ts:13-102`):

| Type | Payload | REST call |
|---|---|---|
| `ADD_ITEM` | `listId`, `name`, `quantity`, client `itemId`, client `listItemId`, `sectionId?`, `unit?` | `POST /lists/items/add` |
| `TOGGLE_ITEM` | `listId`, `listItemId`, `isChecked`, `purchasedQuantity?` | `PATCH /lists/items/toggle` |
| `UPDATE_QUANTITY` | `listId`, `listItemId`, `quantity`, `unit?` | `PATCH /lists/items/quantity` |
| `REMOVE_ITEM` | `listId`, `listItemId` | `DELETE /lists/items/{listItemId}` |
| `UPDATE_ITEM` | `itemId`, `name`, `sectionId?`, `defaultUnit?`, `note?`, optional `listId` | `PATCH /items/{itemId}` |

The envelope carries the command `id` (also sent as `Idempotency-Key`), `type`,
`payload`, `createdAt`, `attempts`, optional `listId`, and optional
`householdId`. Feature hooks populate `householdId` from the cached list detail
so a revocation can purge the whole scope (`apps/web/src/features/lists/hooks/useLists.ts:19-22,63-123`,
`useAddItem.ts:79-120`, `useItems.ts:22-38`).

### Persistence

`OutboxStore` (`apps/web/src/core/outbox/store.ts:130-297`) persists one ordered
array:

| Aspect | Value |
|---|---|
| Database | `grocerun-outbox-{accountKey}-v1` (`store.ts:22-30`) |
| Object store | `outbox` |
| Entry key | `commands` |
| Schema version | `1` (`store.ts:26,75-82`) |
| Serialization | In-memory promise chain, so callers never observe a torn queue (`store.ts:146-154`) |
| Corruption | Invalid payloads are deleted and treated as an empty queue (`store.ts:164-181`) |

All writes are serialized through `withLock()`. Across tabs, actual replay is
serialized by the flush lock.

### FIFO flush

`createOutboxEngine()` (`apps/web/src/core/outbox/outbox-engine.ts:268-476`)
replays commands strictly one at a time in insertion order
(`runFlush()` at `outbox-engine.ts:338-406`). Each request carries
`Idempotency-Key: command.id` (`outbox-engine.ts:94-167`).

`OutboxProvider` kicks the flusher on mount, on `window` `online`, and on
`visibilitychange` → visible (`apps/web/src/core/outbox/OutboxProvider.tsx:72-90`);
`useEnqueueCommand()` also flushes immediately after enqueue when online
(`OutboxProvider.tsx:107-119`).

### Error classification and backoff

| Outcome | Behaviour |
|---|---|
| Success (2xx) | Command is removed; affected queries are invalidated (`outbox-engine.ts:384-393`). |
| Network / `5xx` / `401` / `408` / `429` | Command stays at the head; `attempts` is persisted and a backoff retry is scheduled (`outbox-engine.ts:196-210,358-369`). |
| Other `4xx` | Command is dropped without blocking later commands; a rejection callback fires a toast and affected queries are invalidated (`outbox-engine.ts:371-381`). |
| `HOUSEHOLD_ACCESS_REVOKED` / `MEMBERSHIP_REVOKED` | Every remaining command for that household (or list fallback) is purged once, and the household's cached queries are removed (`outbox-engine.ts:318-336`). |

Backoff is exponential from 1 s up to 30 s (`outbox-engine.ts:33-34,207-210`).
The retry timer is cancelled on `stop()` and `clear()`.

### Canonical ID remapping

An `ADD_ITEM` carries client-generated `itemId` / `listItemId` so a retry is
idempotent and later queued commands can target the optimistic row. When the
server merges a concurrent duplicate or restores a soft-deleted natural key, it
may return canonical IDs that differ from the client's.

After a successful `ADD_ITEM`, `buildRemap()` compares the response IDs with the
command payload (`outbox-engine.ts:212-251`). `OutboxStore.completeCommand()`
then removes the command and atomically rewrites every remaining queued command
that referenced the client IDs (`store.ts:95-121,244-252`). The next flush
therefore targets the canonical row rather than 404ing.

### `drainOutboxForList`

`drainOutboxForList(listId, timeoutMs)`
(`outbox-engine.ts:422-452`) is the `Complete Trip` guard. It:

1. returns `drained` immediately when no command targets the list;
2. returns `offline` when `navigator.onLine === false`;
3. otherwise flushes repeatedly until the list's queue is empty or the deadline
   passes, sleeping on backoff/busy outcomes.

`useCompleteList()` calls it with a 15 s bound and refuses to POST `/complete`
on `offline` or `timeout`, leaving every queued edit intact
(`apps/web/src/features/lists/hooks/useLists.ts:13,175-203`).

### Multi-tab lock

`createOutboxLock()` (`apps/web/src/core/outbox/lock.ts:150-180`) prefers the
Web Locks API with `ifAvailable: true` (`lock.ts:75-87`). Browsers without Web
Locks fall back to a `localStorage` lease (`lock.ts:89-148`) that:

- uses a 30 s lease (`lock.ts:45`),
- re-reads after writing to shrink the claim race (`lock.ts:114-118`), and
- renews the lease every `leaseMs / 3` while the flush runs, so a long slow-network
  flush cannot be joined by a second tab (`lock.ts:120-145`).

## Pure `select` Overlay

The query cache always stores raw server truth. The UI renders
`applyOutboxOverlay(serverData, pendingCommands)`:

```typescript
const data = useMemo(
  () => applyOutboxOverlay(query.data, commands),
  [query.data, commands],
)
```

(`apps/web/src/features/lists/hooks/useListQueries.ts:73-90`)

`applyOutboxOverlay()` (`apps/web/src/core/outbox/overlay.ts:42-151`) replays
pending commands for the target list in order and returns a fresh object; the
input is never mutated. Behaviour:

- `ADD_ITEM` creates an optimistic list item unless the name/item ID already
  exists; alias maps keep later commands pointing at the merged row.
- `TOGGLE_ITEM`, `UPDATE_QUANTITY`, and `REMOVE_ITEM` resolve client-ID aliases
  before finding the row, which preserves `add → toggle → quantity` and
  `add → remove` chains (`EC-001`, `EC-005`).
- `UPDATE_ITEM` edits the catalog snapshot globally, or only when the command's
  optional `listId` matches.

Because the projection is recomputed on top of every refetch, an incoming
`SYNC_CHANGED` invalidation or focus refetch cannot overwrite a still-queued
edit; once the command leaves the queue, server truth takes over with no cache /
outbox drift (`EC-004`).

`applyCatalogOverlay()` (`overlay.ts:158-216`) does the same for the store
catalog read used by autocomplete and offline add, so a queued add is searchable
before confirmation and a second offline add of the same name returns
`ALREADY_EXISTS` (`apps/web/src/features/lists/hooks/useAddItem.ts:70-120`).

## Server Idempotency

### `ProcessedCommand`

The Prisma model (`apps/server/prisma/schema.prisma:211-220`):

```prisma
model ProcessedCommand {
  userId       String
  key          String
  statusCode   Int
  responseJson String
  createdAt    DateTime @default(now())

  @@id([userId, key])
  @@index([createdAt])
}
```

The composite primary key scopes keys per user, and the `createdAt` index backs
the lazy prune.

### `IdempotencyService`

`IdempotencyService.execute()` (`apps/server/src/shared/idempotency.service.ts:56-116`)
runs the handler inside `prisma.$transaction`. When an `Idempotency-Key` is
present it:

1. reads `(userId, key)` and replays the stored status/body on a hit;
2. runs the handler when absent;
3. persists the result **only for 2xx** responses, so a thrown `4xx`/`5xx` rolls
   the key back and never poisons retries;
4. on a `(userId, key)` primary-key collision, re-reads and returns the winner's
   response.

`P2002` handling is scoped to the `processedCommand.create` call
(`idempotency.service.ts:79-98`); domain unique violations propagate untouched.
Expired rows are pruned lazily and fire-and-forget, at most once per 10 minutes
per process (`idempotency.service.ts:9-16,123-141`).

### Idempotent add and remove

`addItemToList()` (`apps/server/src/lists/lists.service.ts:218-402`) accepts
optional client `itemId` / `listItemId` and `idempotentMerge`:

- it resolves the catalog item by natural key first, then by client ID, then
  restores a soft-deleted natural key;
- a client ID that collides with a row in another store/list falls back to a
  server-generated `cuid()`, and the outbox remaps from the response;
- a duplicate active list item returns `200` with the canonical row when
  `idempotentMerge` is set, so concurrent offline adds converge.

`removeItemFromList()` (`lists.service.ts:494-541`) verifies access before any
idempotent success, then returns `200 { success: true }` for an already
soft-deleted item. `toggleListItem()` and `updateListItemQuantity()` use the same
idempotency wrapper (`lists.service.ts:404-492`).

## Call Sequences

### Offline add → flush → canonical remap

```plantuml
@startuml
participant "User" as U
participant "useAddItem" as Hook
participant "OutboxStore" as Store
participant "OutboxEngine" as Engine
participant "REST /lists/items/add" as API
U->Hook: add "Oat Milk"
Hook->Hook: overlay cached list + catalog, choose client IDs
Hook->Store: enqueue ADD_ITEM
Store-->U: pending pill increments
Note over Engine: online / visibility / reconnect
Engine->Store: read head command
Engine->API: POST + Idempotency-Key
API-->Engine: 200/201 canonical ListItem
Engine->Engine: buildRemap(clientIds -> canonicalIds)
Engine->Store: completeCommand(id, remap)
Store->Store: rewrite TOGGLE/QUANTITY/REMOVE payloads
Engine->Engine: invalidate list + lists queries
@enduml
```

### Permanent rejection

```plantuml
@startuml
participant "OutboxEngine" as Engine
participant "REST" as API
participant "QueryClient" as Cache
participant "Toast" as UI
Engine->API: PATCH /lists/items/toggle
API-->Engine: 400 code=LIST_COMPLETED
Engine->Engine: classify permanent
Engine->Engine: removeCommand (or purge household scope)
Engine->Cache: invalidate list / lists / items
Engine->UI: rejection toast explaining the reason
Note over Engine: later unrelated commands continue
@enduml
```

## Layer Boundaries

1. **The cache never holds optimistic writes.** Server data is stored as
   returned; pending commands live only in the outbox and are projected on read.
2. **The outbox is the only durable mutation queue.** React Query mutations are
   not dehydrated (`query-client.ts:34-37`).
3. **Only two entities are queued.** `Item` and `ListItem` commands use the
   outbox; all lifecycle/admin writes call REST through `requireOnline()`
   (`apps/web/src/core/query/network-status.ts:30-38`).
4. **The server is authoritative for IDs and timestamps.** The client supplies
   IDs for idempotent retries, but the response's canonical values win and are
   remapped into the queue.
5. **Rejections are non-blocking.** A permanent `4xx` drops only the offending
   command (or its revoked household scope), not the rest of the queue.

## Failure Modes

| Scenario | Detection | Behaviour | Source |
|---|---|---|---|
| Offline write | No write-time check | Command persists to IndexedDB; UI shows it through the overlay; flush waits for connectivity. | `store.ts`, `overlay.ts`, `OutboxProvider.tsx:72-90` |
| Reload with queued commands | Outbox read on provider mount | Queue is restored from IndexedDB and replayed in order. | `store.ts:164-181`, `useOutboxCommands.ts:31-49` |
| Network drop mid-replay after server commit | Retry sends the same `Idempotency-Key` | Server replays the stored 2xx response; no duplicate rows. | `idempotency.service.ts:67-115` |
| Concurrent duplicate offline adds | `idempotentMerge` + natural key | Both commands succeed; the loser receives the canonical row and remaps. | `lists.service.ts:334-386`, `outbox-engine.ts:212-251` |
| Client ID collides in another store/list | `availableClientId` finds an existing row | Server generates a fresh ID; the outbox remaps from the response. | `lists.service.ts:306-326` |
| Permanent `4xx` | Status classified as non-transient | Command dropped, toast shown, queries invalidated; queue continues. | `outbox-engine.ts:371-381` |
| Household access revoked | Error code `HOUSEHOLD_ACCESS_REVOKED` / `MEMBERSHIP_REVOKED` | Remaining household/list commands purged and cached queries removed in one step. | `outbox-engine.ts:318-336` |
| Two tabs flush concurrently | Web Locks or renewed localStorage lease | Only one tab acquires the lock; the other returns `busy`. | `lock.ts:75-148`, `outbox-engine.ts:397-405` |
| Cache entry corrupt / incompatible | Shape validation in `restoreClient` | Entry deleted, cache treated as empty, REST refetch. | `persister.ts:80-99` |
| Cache older than 30 days | Timestamp check | Entry discarded and current server state fetched. | `persister.ts:96-99` |
| Complete Trip with pending edits | `drainOutboxForList` | Flushes first; offline/timeout rejects completion and keeps edits. | `outbox-engine.ts:422-452`, `useLists.ts:175-203` |

## Tests and Verification Hooks

### Client-side

| File | Coverage |
|---|---|
| `apps/web/src/core/outbox/__tests__/outbox-store.test.ts` | Persistence, ordering, remap, corruption, `clear()` subscriber notification |
| `apps/web/src/core/outbox/__tests__/outbox-engine.test.ts` | FIFO flush, retry/drop classification, canonical remap, drain, household purge |
| `apps/web/src/core/outbox/__tests__/outbox-lock.test.ts` | Web Locks and lease fallback, lease renewal during a long flush |
| `apps/web/src/core/outbox/__tests__/overlay.test.ts` | Add/toggle/quantity/remove/edit projection and alias handling |
| `apps/web/src/core/query/__tests__/persister.test.ts` | Account scoping, max-age discard, corrupt-entry recovery |
| `apps/web/src/core/query/__tests__/query-client.test.ts` | `offlineFirst`, `staleTime`/`gcTime`, mutation non-dehydration |
| `apps/web/src/features/lists/hooks/__tests__/offline-hooks.test.tsx` | Offline add/toggle/quantity/remove, catalog prefetch, `householdId` population |
| `apps/web/src/components/__tests__/pending-sync-pill.test.tsx` | `"N changes pending"` rendering |

### Server-side

| File | Coverage |
|---|---|
| `apps/server/test/lists/idempotency.spec.ts` | Exact response replay and lazy prune |
| `apps/server/test/lists/client-ids.spec.ts` | Client `itemId`/`listItemId`, merge, cross-store collision fallback |
| `apps/server/test/lists/remove-idempotent.spec.ts` | Idempotent DELETE and `_count.items` after soft delete |
| `apps/server/test/lists/error-codes.spec.ts` | `LIST_COMPLETED` / access error codes |
| `apps/server/test/items/store-catalog.spec.ts` | `GET /items/store/:storeId` active catalog and access control |

### E2E

`apps/e2e/tests/offline-outbox.spec.ts` drives offline add/toggle/reload and
reconnect replay; `revocation.spec.ts` and `account-switch.spec.ts` cover durable
isolation and purge. Runs locally via `./scripts/run-e2e.sh`.

## Related Docs

- [`offline-persistence.md`](./offline-persistence.md) — IndexedDB layout, PWA
  app-shell caching, legacy cleanup, and local data clearing.
- [`sse-resync-broadcast.md`](./sse-resync-broadcast.md) — foreground SSE
  invalidation and server broadcast.
- [`auth-restoration.md`](./auth-restoration.md) — durable identity, offline
  shell, and 401 refresh.
- [`soft-delete-cascade.md`](./soft-delete-cascade.md) — soft-delete and
  restore-on-create semantics used by idempotent adds.
- [`shopping-list-state-machine.md`](./shopping-list-state-machine.md) — list
  lifecycle and the `COMPLETED` immutability boundary.
