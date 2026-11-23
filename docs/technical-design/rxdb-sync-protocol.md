# RxDB Sync Protocol

## Purpose

Grocerun uses [RxDB](https://rxdb.info/) (backed by Dexie/IndexedDB) as the Phase 4
local-first database on the web client. Six collections — **section**, **item**, **list**,
**listItem**, **store**, **household** — replicate with the NestJS server via a custom
pull/push/stream protocol built on RxDB's `replicateRxCollection()`.

This document describes:

- The **authoritative split** that governs which collections push and which are pull-only.
- How **checkpoint-based pagination** drives deterministic pull queries over Prisma's
  `(updatedAt, id)` composite index.
- The **push conflict detection** mechanism using `assumedMasterState` and server-authoritative `updatedAt` timestamps.
- The **SSE + polling fallback** real-time architecture that triggers re-pulls.
- How RxDB **retries**, **tombstone reconciliation**, and **conflict handling** work.

## Scope and Non-Goals

### In scope

- The six RxDB collections, their replication modes (push enabled vs pull-only), and the
  rationale for the split.
- The `pull.handler` and `push.handler` implementations in
  `apps/web/src/core/rxdb/database.ts`.
- The server pull/push dispatch in `apps/server/src/sync/` and collection-specific sync handlers.
- Checkpoint pagination, tombstone window, and `buildPullWhere` in
  `apps/server/src/sync/sync-helpers.ts`.
- Push conflict detection via `assumedMasterState.updatedAt` comparison and server-assigned `updatedAt` on writes.
- SSE broadcast (`apps/server/src/sync/sse-broadcast.service.ts`) and the single shared
  `EventSource` feeding into per-collection pull Rx Subjects.
- Periodic polling fallback, visibility-change resync, and SSE reconnect logic.
- Auth token handling within the sync loop (401 → refresh → retry).
- Household subtree removal on `HOUSEHOLD_REMOVED` SSE event.

### Out of scope / non-goals

- **REST API endpoint design**: Documented separately in the API docs. This doc covers
  only `/api/v1/sync/:collection/pull`, `/api/v1/sync/:collection/push`, and
  `/api/v1/sync/stream`.
- **RxDB internals**: How RxDB's replication protocol works under the hood (checkpoint
  storage, conflict meta, etc.) is assumed knowledge. See
  [RxDB Replication docs](https://rxdb.info/replication.html).
- **Schema details**: RxJsonSchema definitions live in
  `apps/web/src/core/rxdb/schema.ts` and are summarised here only for context.
- **Offline write buffering**: RxDB handles local writes transparently. This doc covers
  the online push/pull mechanics, not the offline queue.
- **Data migration / schema versioning**: `section`, `item`, `listItem`, `store`, and `household` are at schema version `0`; `list` is at schema version `1` (`apps/web/src/core/rxdb/schema.ts:140`, migrated in `database.ts:231-237`).
- **Multi-tab coordination**: Each browser tab maintains its own RxDB instance. There is
  no BroadcastChannel or SharedWorker coordination between tabs.

## Sync Model

### Authoritative split

The six collections split into two categories:

| Category | Collections | Behaviour | Rationale |
|----------|-------------|-----------|-----------|
| **Local-first** | `item`, `listItem` | Client writes locally first, then pushes to server. Server validates and may return conflicts. | These are the high-frequency mutation targets during shopping and list management. Offline writes must work. |
| **Server-authoritative** | `section`, `list`, `store`, `household` | All mutations go through REST endpoints only. Server broadcasts SSE → client re-pulls. These collections are **pull-only** (no push). | These are configuration/admin data. Mutations are infrequent and require server-side invariants (e.g. unique names per store, household membership validation). |

**File**: `apps/web/src/core/rxdb/database.ts:360-420` — `enablePush` is `true` only for
`item` and `listItem`.

### Replication lifecycle

Each collection's replication goes through these phases:

```plantuml
@startuml
[*] --> Idle : db.addCollections()
Idle --> InitialPull : resyncAll()
InitialPull --> LiveStreaming : pull batch 0 (no checkpoint)
LiveStreaming --> Pulling : SSE event / periodic timer / visibility change
Pulling --> LiveStreaming : pull batch N (with checkpoint)
LiveStreaming --> Error : network failure / 401 / server error
Error --> LiveStreaming : retryTime (10s) / successful retry
LiveStreaming --> Idle : db.destroy() / window close
@enduml
```

Key transitions:

1. **InitialPull**: Happens immediately after collection creation via `resyncAll()`
   (`database.ts:265-270`). RxDB receives checkpoint `null` and pulls the full dataset.
2. **LiveStreaming**: The steady state. RxDB's `live: true` config keeps the
   `pull.handler` ready for the next checkpoint interval.
3. **Pulling**: Triggered by:
   - SSE `RESYNC` or `SYNC_CHANGED` event → emits `'RESYNC'` into all six pull Subjects
     (`database.ts:765-776`).
   - Periodic 5-second `setInterval` fallback when SSE is disconnected
     (`database.ts:647-660`).
   - Browser `visibilitychange` to `visible` → calls `resyncAll()`
     (`database.ts:605-630`).
4. **Error**: Retries automatically after `retryTime: 10_000` ms (`database.ts:422`).
   On 401, the handler attempts a token refresh and retries once before throwing.

### Re-pull trigger flow

```plantuml
@startuml
package "Re-pull Triggers" {
[SSE EventSource\n/api/v1/sync/stream] as SSE
[setInterval(resyncAll, 5000)\nperiodic fallback] as Timer
[visibilitychange → visible\nbrowser tab focus] as Vis
[REST mutation response\n(resyncXxx() call after mutation)] as REST
}
package "Client (browser)" {
[6 per-collection pull Subjects\n(Rx.Subject)] as Subjects
[RxDB replicateRxCollection()] as RxDB
[Dexie / IndexedDB] as DB
}
SSE --> Subjects : RESYNC / SYNC_CHANGED
Timer --> Subjects
Vis --> Subjects
REST --> Subjects : resyncSections(), resyncLists(), etc.
Subjects --> RxDB : emit 'RESYNC'
RxDB --> DB : pull.handler → GET /sync/:collection/pull
@enduml
```

**File**: `apps/web/src/core/rxdb/database.ts:704-780` — SSE connection setup and event
routing. Lines 233-304 define the individual `resyncXxx()` helpers called from REST
mutation responses.

## Call Sequence

### Pull (normal flow)

```plantuml
@startuml
participant "RxDB Client" as Rx
participant "sync.controller.ts" as Ctrl
participant "sync.service.ts" as Svc
participant "sync-helpers.ts" as Pull
participant "Prisma → SQLite" as DB
Rx->Ctrl: GET /sync/:collection/pull?updatedAt=...&id=...&batchSize=50
Note over Rx: checkpoint = last known (updatedAt, id)\nnull on initial pull
Ctrl->Ctrl: decode JWT → userId
Ctrl->Svc: pull(collection, checkpoint, batchSize, userId)
Svc->Pull: buildPullWhere(collection-specific filter, checkpoint)
Note over Pull: 1. base filter (accessible storeIds)\n2. tombstone window (deletedAt >= now - 30d)\n3. checkpoint pagination (updatedAt > cp OR (updatedAt = cp AND id > cp))
Svc->DB: findMany({ where, orderBy, take: limit })
DB-->Svc: rows[]
Svc->Pull: computeCheckpoint(rows, checkpoint)
Note over Svc: checkpoint = { id, updatedAt } from last row\nor prior checkpoint if empty
Svc-->Ctrl: { documents: SyncDocument[], checkpoint }
Ctrl-->Rx: 200 JSON response
Note over Rx: RxDB stores checkpoint locally\nnext pull resumes from here
@enduml
```

**Files**:
- Pull handler registration: `apps/web/src/core/rxdb/database.ts:422-575`
- Server pull dispatch: `apps/server/src/sync/sync.controller.ts:35-50`
- Pull helper (shared): `apps/server/src/sync/sync-helpers.ts:12-102`

### Push (local-first collections)

Only `item` and `listItem` execute push. All other collections return empty arrays from
their push handlers (`apps/server/src/sync/sync.service.ts:98-128`).

```plantuml
@startuml
participant "RxDB Client (local write)" as Rx
participant "sync.controller.ts" as Ctrl
participant "sync.service.ts" as Svc
participant "collection-specific push\n(e.g., list-item-sync.ts)" as Handler
participant "Prisma → SQLite" as DB
participant "SseBroadcastService" as SSE
Note over Rx: User mutates item or listItem offline-first
Rx->Rx: write to IndexedDB (optimistic)
Note over Rx: Next replication tick
Rx->Ctrl: POST /sync/:collection/push
Note over Rx, Ctrl: Body: PushRow[]\n{ assumedMasterState, newDocumentState, ... }
Ctrl->Ctrl: decode JWT → userId
Ctrl->Svc: push(collection, rows, userId)
Svc->Handler: pushItems(deps, rows, userId) / pushListItems(deps, rows, userId)
loop for each row
Handler->DB: find current server state (by id)
alt row is DELETE
Handler->DB: soft-delete (deleted=true, deletedAt=now)
Note over Handler: Server-side soft-delete preserves referential integrity
else row is CREATE or UPDATE
Handler->DB: find matching soft-deleted row (restore-on-create)
alt soft-deleted row found
Handler->DB: restore (deleted=false, deletedAt=null)
else no soft-deleted row
Handler->DB: upsert
end
end
Note over Handler: Conflict detection:
alt assumedMasterState.updatedAt !== current.updatedAt
Note over Handler: CONFLICT – server state diverged
Handler-->Rx: push back server state as conflict doc
else assumedMasterState.updatedAt === current.updatedAt
Note over Handler: ACCEPT – no conflict
Handler->DB: write new state with server-authoritative updatedAt = new Date()
end
end
Handler->Svc: resolve household member IDs from push rows
Svc-->SSE: notifyChanged(affectedUserIds, { collections, reason: 'push' })
alt conflicts exist
SSE-->Rx: SYNC_CHANGED (re-pull to reconcile)
Svc-->Ctrl: SyncDocument[] (conflicts)
Ctrl-->Rx: 200 JSON array of conflicts
Note over Rx: RxDB replays conflict tombstones locally\nre-pull picks up server-authoritative state
else no conflicts
Svc-->Ctrl: []
Ctrl-->Rx: 200 JSON []
end
@enduml
```

**Files**:
- Push handler registration: `apps/web/src/core/rxdb/database.ts:360-420`
- Server push dispatch + collection routing: `apps/server/src/sync/sync.service.ts:98-128`
- Item push: `apps/server/src/sync/collections/item-sync.ts:103-160`
- ListItem push: `apps/server/src/sync/collections/list-item-sync.ts:128-193`
- Server-authoritative `updatedAt` + conflict checks: `list-item-sync.ts:128-141`,
  `item-sync.ts:103-116`

### SSE stream (real-time trigger)

```plantuml
@startuml
participant "RxDB Client" as Rx
participant "sync.controller.ts\n(stream endpoint)" as SSE
participant "SseBroadcastService" as Broadcast
participant "REST services" as REST
participant "Server heartbeat" as Timer
Rx->SSE: GET /api/v1/sync/stream?token=...
Note over SSE: EventSource can't use headers\ntoken passed as query param
SSE->SSE: decode JWT from query param
SSE->Broadcast: register(userId, res)
Broadcast-->SSE: unregister function
SSE-->Rx: event: RESYNC\n(initial push on connect)
Rx->Rx: emit 'RESYNC' to all pull Subjects
loop every 15 seconds
Timer->SSE: send 'event: HEARTBEAT'
SSE-->Rx: resets 20s client watchdog
end
Note over REST: External mutation occurs\n(e.g., PATCH /stores/:storeId)
REST->Broadcast: notifyChanged(userIds, { collections: ['store'], reason: 'store-mutation' })
Broadcast-->Rx: event: SYNC_CHANGED\n{ collections: ['store'] }
Rx->Rx: emit 'RESYNC' to store pull Subject
Note over Rx: SSE connection drops
Rx->Rx: close EventSource
Rx->Rx: start setInterval(resyncAll, 5000)
Note over Rx: SSE reconnects after 5s
alt SSE reconnects
Rx->SSE: GET /api/v1/sync/stream?token=... (new connection)
Rx->Rx: stop periodic timer
end
@enduml
```

**Files**:
- SSE endpoint: `apps/server/src/sync/sync.controller.ts:50-68`
- SSE broadcast service: `apps/server/src/sync/sse-broadcast.service.ts` (61 lines)
- Client SSE connection: `apps/web/src/core/rxdb/database.ts:704-780`
- Periodic fallback: `apps/web/src/core/rxdb/database.ts:647-660`

### Household removal (cascade delete via SSE)

```plantuml
@startuml
participant "RxDB Client" as Rx
participant "sync.controller.ts" as SSE
participant "SseBroadcastService" as Broadcast
participant "households.service.ts" as REST
REST->REST: cascadeSoftDeleteHousehold(tx, householdId, now)
REST->Broadcast: notifyHouseholdRemoved([userId], householdId)
Broadcast-->Rx: event: HOUSEHOLD_REMOVED\n{ householdId }
Rx->Rx: removeHouseholdSubtreeFromLocalDb(householdId)
Note over Rx: 1. find stores in household\n2. find sections, items, lists in each store\n3. delete listItems → lists → items → sections → stores → household\n4. Promise.allSettled for idempotent retry
@enduml
```

**File**: `apps/web/src/core/rxdb/database.ts:805-862` — `removeHouseholdSubtreeFromLocalDb()`

## Layer Boundaries

```plantuml
@startuml
package "Web Client (browser)" as Client {
package "UI Layer" as UI {
[React hooks\n(useRxCollection, useRxQuery)] as Hooks
}
package "RxDB Layer" as RxDB {
[database.ts\ngetRxDb() → singleton instance\ngrocerun-{accountKey}-v9] as LocalDB
[6 per-collection Rx Subjects\n(resync trigger)] as PullSubjects
[pull.handler × 6\nGET /sync/:collection/pull] as PullHandlers
[push.handler × 2\n(item, listItem)\nPOST /sync/:collection/push] as PushHandlers
[schema.ts\n6 RxJsonSchema definitions] as Schemas
[EventSource\n/api/v1/sync/stream] as SSE
}
package "Storage" as Storage {
[Dexie / IndexedDB\n(persistent local store)] as Dexie
}
package "Auth" as Auth {
[core/auth/session.ts\ngetAccessToken()\nrefreshAccessToken()] as Tokens
}
Hooks --> LocalDB
RxDB --> Storage
RxDB --> Auth
}
package "NestJS Server" as Server {
package "Transport" as Transport {
[HTTP (pull/push)] as HTTP
[SSE endpoint\nGET /sync/stream] as SSE_EP
}
package "Controllers" as Controllers {
[sync.controller.ts\npull(), push(), openStream()] as SyncCtrl
}
package "Services" as Services {
[sync.service.ts\ndispatch to collection handlers] as SyncSvc
[sync-helpers.ts\nbuildPullWhere, computeCheckpoint] as PullHelper
[sse-broadcast.service.ts\nMap<userId, Set<Response>>] as Broadcast
}
package "Collection Handlers" as Handlers {
[sync/collections/item-sync.ts\npushItems()] as ItemSync
[sync/collections/list-item-sync.ts\npushListItems()] as LI_Sync
[section/list/store/household\n(pull-only, push → [])] as Others
}
package "Shared" as Shared {
[shared/access.service.ts] as Access
[shared/cascade-soft-delete.ts] as Cascade
}
package "Persistence" as ServerDB {
[Prisma ORM] as Prisma
[SQLite (dev & prod)] as SQLite
}
Transport --> Controllers
Controllers --> Services
Services --> Handlers
Handlers --> ServerDB
Handlers --> Shared
Handlers --> Broadcast
Broadcast --> SSE_EP
}
Client --> Server : HTTPS
SSE_EP --> Client : text/event-stream
@enduml
```

### Boundary rules

1. **Client push is opt-in**: Only `item` and `listItem` register a `push.handler`.
   All other collections set `enablePush: false` (`database.ts:360-420`).
2. **Pull handler is universal**: All six collections register a `pull.handler`.
   Server-authoritative collections re-pull after every REST mutation.
3. **Server push is opt-in by collection**: `sync.service.ts:98-128` routes only
   `item` and `listItem` to collection-specific push handlers. All others return
   `[]` (no-op).
4. **SSE fan-out is collection-scoped**: The `SYNC_CHANGED` event includes a
   `collections` array. The client only emits `'RESYNC'` into the pull Subjects for
   the affected collections (`database.ts:664-700`).
5. **Periodic resync is universal**: When SSE is disconnected, `setInterval(resyncAll, 5000)`
   fires `'RESYNC'` into all six pull Subjects, not just a subset.
6. **Auth is decoupled**: The client's token helpers (`database.ts:51-77`) are shared
   between pull and push handlers. On 401, both handlers attempt one token refresh
   before failing.

## Key Types and Objects

### Client-side

#### `RxDB` singleton (`apps/web/src/core/rxdb/database.ts:159-190`)

```typescript
// Promise-cached singleton; cleared on failure or account switch
export function getRxDb(): Promise<GrocerunDatabase> {
  // name: accountScopedDbName(accountKey) -> `grocerun-${accountKey}-v9`
  // storage: wrappedValidateZSchemaStorage (dev) / Dexie (prod)
  // Six collections added via addCollections()
  // After creation: start replication, resyncAll(), startPeriodicResync()
}
```

#### Replication config pattern (`apps/web/src/core/rxdb/database.ts:422-555`)

```typescript
// Each collection uses this pattern (e.g. `grocerun-${collectionName}-sync-v1`)
replicateRxCollection({
  collection,
  replicationIdentifier: `grocerun-${collection.name}-sync-v1`,
  live: true,
  retryTime: 10_000,
  deletedField: '_deleted',
  pull: {
    batchSize: 50,
    handler: async (lastCheckpoint) => {
      // GET /api/v1/sync/{collection}/pull?updatedAt=...&id=...&limit=50
      // On 401 → refreshAccessToken() + retry once
      // Returns { documents: RxDocument[], checkpoint: Checkpoint }
    },
  },
  push: collection.name === 'item' || collection.name === 'listItem'
    ? {
        batchSize: 50,
        handler: async (rows) => {
          // POST /api/v1/sync/{collection}/push
          // Body: RxReplicationWriteToMasterRow[]
          // On 401 → refreshAccessToken() + retry once
          // Response: SyncDocument[] (conflict documents)
        },
      }
    : undefined,
});
```

#### `RxReplicationWriteToMasterRow` (RxDB built-in)

```typescript
// Each push row sent to the server contains:
export type RxReplicationWriteToMasterRow<RxDocType> = {
  assumedMasterState: RxDocType | null;   // client's last-known server state
  newDocumentState: RxDocType;             // client's current local state
};
```

### Server-side

#### Pull response (`apps/server/src/sync/sync.types.ts:19-33`, `sync.controller.ts:35-50`)

```typescript
// Response shape returned from GET /sync/:collection/pull
interface PullResponse {
  documents: SyncDocument[];       // array of documents (with _deleted for tombstones)
  checkpoint: SyncCheckpoint | null; // { id: string; updatedAt: string } or null
}
```

#### Push request and response (`apps/server/src/sync/sync.controller.ts:46-59`)

```typescript
// Request body for POST /sync/:collection/push
interface PushRow {
  assumedMasterState: Record<string, unknown> | null;
  newDocumentState: Record<string, unknown>;
}

// Response body (`apps/server/src/sync/sync.types.ts:33`)
type PushResponse = SyncDocument[]; // Conflicting master states; empty array = all accepted
```

#### `SyncCheckpoint` (`apps/server/src/sync/sync-helpers.ts:45-52`)

```typescript
interface SyncCheckpoint {
  id: string;
  updatedAt: string; // ISO-8601
}
```

#### `SyncDocument` (per-collection `toDoc` mapper)

```typescript
// Each collection provides a mapper that transforms a Prisma row into a sync document.
// The `_deleted` field is added when `row.deleted === true`.

// Example (section):
interface SectionSyncDocument {
  id: string;
  name: string;
  order: number;
  storeId: string;
  updatedAt: string;
  _deleted?: boolean; // RxDB tombstone field
}
```

#### `PushRow` types per collection

```typescript
// apps/server/src/sync/collections/item-sync.ts
interface ItemPushRow {
  id: string;
  name: string;
  storeId: string;
  sectionId?: string | null;
  defaultUnit?: string | null;
  purchaseCount: number;
  lastPurchased?: string | null;
  updatedAt: string;
}

// apps/server/src/sync/collections/list-item-sync.ts
interface ListItemPushRow {
  id: string;
  listId: string;
  itemId: string;
  isChecked: boolean;
  quantity: number;
  unit?: string | null;
  purchasedQuantity?: number | null;
  updatedAt: string;
}
```

#### `buildPullWhere` parameters (`apps/server/src/sync/sync-helpers.ts:12-39`)

```typescript
// Returns a Prisma WHERE clause combining:
// 1. Collection-specific base filter (e.g. storeId IN accessibleStoreIds)
// 2. Tombstone window: deleted=false OR deletedAt >= (now - TOMBSTONE_WINDOW_MS)
// 3. Checkpoint pagination: updatedAt > cp.updatedAt OR (updatedAt = cp.updatedAt AND id > cp.id)

const TOMBSTONE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
```

#### `SseBroadcastService` (`apps/server/src/sync/sse-broadcast.service.ts`)

```typescript
class SseBroadcastService {
  private connections: Map<string, Set<Response>>;

  register(userId: string, res: Response): () => void;
    // Returns unregister function

  notifyChanged(
    userIds: string[],
    payload: { collections: string[]; reason: string },
  ): void;
    // Sends event: SYNC_CHANGED\n{ collections, reason }

  notifyHouseholdRemoved(userIds: string[], householdId: string): void;
    // Sends event: HOUSEHOLD_REMOVED\n{ householdId }

  unregisterAll(userId: string): void;
}
```

## Failure Modes

### Pull failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Network error (fetch fails) | RxDB retry layer | Waits `retryTime: 10_000` ms, retries. Exponential backoff is RxDB-managed. | `database.ts:422` |
| 401 Unauthorised | `pull.handler` checks status | Calls `refreshAccessToken()`, retries once. If refresh also fails, invalidates session and throws so RxDB retries later. | `database.ts` |
| 403 Forbidden (opaque) | Server returns `ForbiddenException` | RxDB throws permanently on non-401 errors. Client enters error state. No entity existence leak — server returns same error for "not found" and "access denied". | `sync.service.ts:240-271` |
| 500 Server error | `pull.handler` receives non-2xx | Throws to RxDB; retries after `retryTime`. No special retry logic. | `database.ts:472-480` |
| Checkpoint drift | RxDB's internal reconciliation | RxDB detects mismatched document versions and triggers a fresh pull from checkpoint `null` (not currently configured — relies on RxDB defaults). | RxDB internal |
| SSR / non-browser environment | `EventSource` not available | The periodic resync (setInterval) is not started. No SSE. Pull still works on demand. | `database.ts:647-660` |

### Push failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Network error | `push.handler` fetch fails | Throws to RxDB; retries after `retryTime`. Client retains pending writes in IndexedDB. | `database.ts` |
| 401 Unauthorised | `push.handler` checks status | Same token refresh + retry-once as pull. | `database.ts` |
| Conflict (`CONCURRENT_EDIT`) | `assumedMasterState.updatedAt` mismatch or parent `listId` mismatch | Returns current server state as a conflict document (`withConflictReason(..., 'CONCURRENT_EDIT')`). RxDB reconciles locally and re-pulls. | `item-sync.ts`, `list-item-sync.ts:106-118` |
| Parent deleted (`DELETED`) | Parent list missing or soft-deleted | Push returns tombstone conflict (`_deleted: true`) with reason `DELETED`. Client reconciles by soft-deleting locally. | `list-item-sync.ts:85-89` |
| Membership revoked (`MEMBERSHIP_REVOKED`) | `verifyStoreAccess` throws `ForbiddenException` | Push returns tombstone conflict (`_deleted: true`) with reason `MEMBERSHIP_REVOKED`. Client reconciles locally. | `list-item-sync.ts:91-99` |
| List completed (`LIST_COMPLETED`) | Parent `list.status === 'COMPLETED'` | Push returns tombstone conflict (`_deleted: true`) with reason `LIST_COMPLETED`. Client reconciles locally. | `list-item-sync.ts:101-104` |
| Duplicate / restore (`DUPLICATE`) | Soft-deleted row restored under canonical ID, active duplicate found, or Prisma `P2002` race | Returns canonical server row with reason `DUPLICATE` so the client reconciles onto the canonical PK. | `list-item-sync.ts:148-211` |

### SSE failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| SSE connection drops | `EventSource.onerror` fires | Closes EventSource. Starts `setInterval(resyncAll, 5000)`. Reconnects after 5-second delay. | `database.ts:728-750` |
| SSE reconnects successfully | `EventSource.onopen` fires | Stops periodic resync interval. Sends initial `RESYNC` on connect. | `database.ts:712-725` |
| Token expired on SSE | SSE endpoint returns error | `EventSource` auto-reconnects after connection close. New connection includes refreshed token from query param. | No explicit retry — reconnect is EventSource built-in. |
| SSE heartbeat missing (>20s) | Client 20s watchdog timer (`database.ts:718-752`) | Watchdog detects missing `event: HEARTBEAT` (sent every 15s by server `sync.controller.ts:132-134`), closes EventSource, starts periodic resync, and reconnects after 5s. | `sync.controller.ts:132-134`, `database.ts:718-752` |
| Browser tab hidden → SSE throttled | Browser throttles EventSource | When tab becomes visible again, `visibilitychange` listener triggers `resyncAll()` to all collections, compensating for missed events. | `database.ts:605-630` |

### Auth token failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Token refresh fails | `refreshAccessToken()` returns null/throws | Pull/push handler invalidates session and throws. RxDB retries later. UI may show stale data until user re-authenticates. | `database.ts` |
| E2E test token | `sessionStorage.__grocerun_test_token__` | Handled inside `core/auth/session.ts` (`getAccessToken()`). Used only in Playwright tests. | `session.ts` |
| Token valid but expired mid-stream SSE | SSE endpoint returns error | SSE auto-reconnects with new token. | `database.ts:728-750` |

### Data integrity failures

| Scenario | Detection | Behaviour | Source |
|----------|-----------|-----------|--------|
| Partial household subtree removal | `Promise.allSettled` partial failure | Retries on next tick. Idempotent because `removeHouseholdSubtreeFromLocalDb` checks existence before deleting. | `database.ts:855-862` |
| Tombstone window expiry (>30 days) | Pull query excludes deleted rows outside window | Server returns gap in checkpoint sequence. Client's next pull starts from the checkpoint after the gap. RxDB handles missing documents. | `sync-helpers.ts:16-22` |
| Cascade delete race (REST deletes store while offline) | Client has stale data | On SSE reconnect or manual resync, pull includes tombstone rows for the deleted store. Client reconciles locally. | Pull handler (tombstone window) |
| Two tabs push same item | Server's `assumedMasterState` detection | Second pusher's `assumedMasterState.updatedAt` no longer matches server state → conflict returned. Client reconciles. | Push conflict detection |

## Tests and Verification Hooks

### Client-side tests

| File | What it covers | Status |
|------|---------------|--------|
| `apps/web/src/core/rxdb/__tests__/account-scoping.test.ts` | Account-scoped DB naming (`grocerun-{accountKey}-v9`) and teardown on account change | Written |
| `apps/web/src/core/rxdb/__tests__/sync-stream.test.ts` | SSE `SYNC_CHANGED` collection routing and `HOUSEHOLD_REMOVED` handling | Written |
| *(planned)* `replication` / `removeHousehold` unit suites | Pull/push handler construction, 401 token refresh, subtree cascade retry | Planned (`apps/web/src/core/rxdb/__tests__/`) |

### Server-side tests

| File | What it covers | Status |
|------|---------------|--------|
| `apps/server/test/sync/item-push.spec.ts` | Push items: create, update, delete, restore-on-create, conflict detection via `assumedMasterState` | Written |
| `apps/server/test/sync/listitem-push.spec.ts` | Push listItems: create, update, delete, restore-on-create, `LIST_COMPLETED` / `MEMBERSHIP_REVOKED` / `DELETED` / `CONCURRENT_EDIT` / `DUPLICATE` conflicts | Written |
| `apps/server/test/sync/unique-constraint-regression.spec.ts` | Regression tests for `@@unique([..., deleted])` constraint — ensures soft-deleted rows don't block new active rows | Written |
| `apps/server/test/sync/pull-all-collections.spec.ts` | Checkpoint-based pagination, `buildPullWhere` correctness, tombstone window boundary | Written |
| `apps/server/test/sync/sse-broadcast.spec.ts` | SSE broadcast service: register, notifyChanged, notifyHouseholdRemoved, unregisterAll | Written |
| `apps/server/test/auth/household-access.spec.ts` | Opaque error behaviour — same 403 for "not found" and "access denied" during sync pull | Written |

### E2E tests

| File | What it covers | Status |
|------|---------------|--------|
| `apps/e2e/tests/list-journey.spec.ts` | Full round-trip: write locally → push → pull → verify server state | Written |
| `apps/e2e/tests/shopping-journey.spec.ts` | SSE connection, mutation triggers SYNC_CHANGED, client re-pulls | Written |
| `apps/e2e/tests/shopping-journey.spec.ts` | Offline writes queued locally, pushed on reconnect, conflicts resolved | Written |
| `apps/e2e/tests/account-switch.spec.ts` | Household deletion cascades via SSE → client removes subtree | Written |

### Running the tests

```bash
# Server sync tests
npx vitest run apps/server/test/sync/

# All server tests
npm test -w apps/server

# Web RxDB tests
npx vitest run apps/web/src/core/rxdb/__tests__/

# E2E critical journeys (requires `npm run dev`)
npm run e2e:run -w e2e -- list-journey.spec.ts shopping-journey.spec.ts account-switch.spec.ts
```

### Verification hooks

Key debug/observability points:

1. **RxDB devtools**: In development, `wrappedValidateZSchemaStorage` runs schema validation
   on every write. Validation errors surface immediately in the console.
2. **SSE event trace**: SSE events are emitted via `emitDiagnostic` and routed
   in `database.ts:664-700`.
3. **E2E test token**: Setting `sessionStorage.__grocerun_test_token__` before page load
   bypasses real auth token resolution — useful for local manual testing.

## Database Lifecycle

### Destroy-on-shrink rule

> **When the client's authorization scope shrinks, the local RxDB database is destroyed and recreated. All collections re-pull from the server. Queued offline writes from the old scope are discarded. No old data crosses the boundary.**

This rule is the durable revocation contract. It applies to three triggers:

| Trigger | Detection | Scope |
|---------|-----------|-------|
| **Account switch** | `getAccountKey()` mismatch (client-side, triggers page reload via GROCERUN-69) | Full database |
| **Membership revocation** | Pull returns 403 (server enforces per-request) | Full database |
| **Token invalidation** | Pull returns 401 → `invalidateSession()` → `onSessionChange('invalidated')` → database teardown (GROCERUN-69) | Full database |

All three triggers are **reactively detectable** — the server already enforces access at the pull/push boundary. A stale offline write cannot land even if the client tries, because the server rejects it with 403 or 401. No proactive generation counter or server-side reset signal is needed.

The implementation path:

1. **GROCERUN-69** wires `onSessionChange('invalidated')` → `teardownSyncInfrastructure()` in `database.ts`, closing SSE and cancelling all replication states.
2. **GROCERUN-62** scopes the RxDB database identity to `{accountKey}`, ensuring account switch destroys and recreates the database (already triggered by page reload).
3. **GROCERUN-65B** formalises the teardown in `resetRxDb()`: call `teardownSyncInfrastructure()` → destroy database → reinitialise → re-pull all collections.

The key implementation invariant: `resetRxDb()` must cancel all active replications via `cancelAllReplications()` (which calls `.cancel()` on each replication state) **before** clearing the `activeReplications` array and closing the database. Failing to cancel first can leave replication promises dangling. GROCERUN-69 already enforces this via `teardownSyncInfrastructure()`.

### Scoping decision: full database vs per-collection

There are three arguments for destroying the entire database on ANY scope shrink, rather than attempting per-collection teardown:

1. **Simplicity.** No scoping logic. No "affected collections" analysis. One teardown path for all three triggers.
2. **Correctness.** Per-collection teardown requires knowing which collections are owned by the revoked household. That information is itself stored in the database being torn down — a circular dependency.
3. **Performance is acceptable.** All six collections are small (configuration and list data, not media blobs). A full re-pull is fast.

## Related Docs

- `apps/web/src/core/rxdb/database.ts` — Client RxDB setup, replication config, SSE
  connection, periodic resync (630 lines).
- `apps/web/src/core/rxdb/schema.ts` — Six RxJsonSchema definitions, version 0
  (238 lines).
- `apps/web/src/core/auth/session.ts` — `getAccessToken()` / `refreshAccessToken()` /
  `invalidateSession()` used by sync handlers.
- `apps/server/src/sync/sync.controller.ts` — Pull, push, and stream endpoints
  (142 lines).
- `apps/server/src/sync/sync.service.ts` — Pull/push dispatch and access control
  (258 lines).
- `apps/server/src/sync/sync-helpers.ts` — `buildPullWhere`, `computeCheckpoint`, shared
  pull handler (102 lines).
- `apps/server/src/sync/collections/item-sync.ts` — Item push handler with conflict
  detection and restore-on-create.
- `apps/server/src/sync/collections/list-item-sync.ts` — ListItem push handler with
  membership/status gating (`LIST_COMPLETED`, `MEMBERSHIP_REVOKED`, `DELETED`,
  `CONCURRENT_EDIT`, `DUPLICATE`).
- `apps/server/src/sync/sse-broadcast.service.ts` — In-memory SSE fan-out service
  (61 lines).
- `apps/server/src/shared/cascade-soft-delete.ts` — Cascade soft-delete functions used
  by REST services; sync pull queries respect the tombstone window.
- [`docs/technical-design/soft-delete-cascade.md`](./soft-delete-cascade.md) — Soft-delete
  lifecycle, cascade order, restore-on-create pattern, and tombstone window rationale.
- [`docs/technical-design/shopping-list-state-machine.md`](./shopping-list-state-machine.md) —
  List lifecycle (`PLANNING` / `SHOPPING` editable; `COMPLETED` immutable).
- [`docs/constraints/local-first-and-sync.md`](../constraints/local-first-and-sync.md) —
  High-level sync architecture and concurrency model.
- [RxDB Replication](https://rxdb.info/replication.html) — Official RxDB replication
  protocol documentation.
