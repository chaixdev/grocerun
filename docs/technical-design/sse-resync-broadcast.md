# SSE Resync Broadcast

## Purpose

The SSE stream is a **foreground-only invalidation channel**. The REST API is
the single write authority; connected browsers use server-sent events to learn
which TanStack Query cache roots changed and to purge households they lost
access to.

The protocol prioritises convergence over avoiding a redundant refetch. A client
that wrote a change still receives the corresponding `SYNC_CHANGED` event because
the server may add or restore canonical fields that are absent from the response.
All connections for that user, including other tabs and devices, receive the
event.

## Ownership and Scope

- `SseBroadcastService` is the single, app-wide connection registry. It is
  provided by global `SharedModule`; feature modules and `SyncModule` consume that
  provider and must not register another provider instance.
- `SseSyncBroadcastService` resolves a store or household to member user IDs, then
  delegates to `SseBroadcastService`.
- `SyncController` registers the browser's stream connection and emits the
  heartbeat.
- `apps/web/src/core/sse/event-stream.ts` owns one `EventSource` per browser
  session and maps events to `queryClient.invalidateQueries()` /
  `purgeHouseholdQueries()`.
- The connection registry is in-memory and process-local. A multi-process
  deployment needs a shared pub/sub transport such as Redis.

## Event Contract

| Event | Server payload | Client action |
|---|---|---|
| `HEARTBEAT` | `{}` | Reset the 20-second inactivity watchdog. No refetch. Sent every 15 seconds. |
| `SYNC_CHANGED` | `{ collections: SyncCollection[], reason: string }` | Invalidate only the query roots derived from the named collections. Malformed, empty, or missing `collections` falls back to invalidating the whole cache. |
| `HOUSEHOLD_REMOVED` | `{ householdId: string }` | Remove that household and its derived caches, then purge its queued outbox commands. |

`EventSource` does not surface SSE comment frames to application code, so the
server sends a named `HEARTBEAT` event instead of `: heartbeat` comments
(`apps/server/src/sync/sync.controller.ts:32-36`). A healthy 15-second heartbeat
prevents the 20-second client watchdog from forcing a reconnect cycle.

There is no `RESYNC` event. The client invalidates the whole cache whenever it
opens the stream after a visible/online transition, which covers missed events
without a separate server event.

## Connection Lifecycle

```plantuml
@startuml
participant "Web client" as C
participant "Auth guard" as A
participant "Sync controller" as S
participant "SSE broadcast service" as B
C->A: GET /api/v1/sync/stream?token=JWT
A->S: authenticated userId
S->B: register user connection
S->C: HEARTBEAT every 15 seconds
B->C: SYNC_CHANGED for every matching connection
C->C: invalidate affected query roots
B->C: HOUSEHOLD_REMOVED
C->C: purge household queries + outbox commands
@enduml
```

`register(userId, response)` stores a response in `Map<userId, Set<Response>>`
and returns a cleanup callback
(`apps/server/src/sync/sse-broadcast.service.ts:23-38`). The controller calls the
callback and clears the heartbeat interval when the HTTP response closes
(`sync.controller.ts:38-42`). A user can have any number of connections; a
broadcast writes to each response in that user's set.

### Foreground-only client

`startForegroundSyncStream()` (`apps/web/src/core/sse/event-stream.ts:60-232`):

- connects only while the document is visible
  (`event-stream.ts:150-167,217`);
- closes the `EventSource` on `document.hidden` (`event-stream.ts:197-207`);
- reconnects and invalidates the whole cache on
  `visibilitychange` → visible and on `window` `online`
  (`event-stream.ts:187-195,213-215`);
- closes immediately on `window` `offline` (`event-stream.ts:209-211,215`);
- arms a 20-second watchdog on open and on every message/event; a timeout closes
  the source and schedules a reconnect (`event-stream.ts:106-122`);
- reconnects after a fixed 5-second delay on error (`event-stream.ts:27,181-184`).

Because the tab closes the source when hidden, no background polling or live
stream traffic runs while the tab is backgrounded.

## Broadcast Semantics

### REST and outbox mutations

Every REST mutation that changes replicated documents broadcasts a scoped
collection list through `SseSyncBroadcastService.byStore()` or `byHousehold()`.
These helpers look up the household's members and call
`SseBroadcastService.notifyChanged()`; failures are logged and never block the
mutation (`apps/server/src/shared/sse-sync-broadcast.service.ts:19-63`).

`apps/server/src/shared/sync-change.ts` defines the typed `SYNC_CHANGE`
manifests. A manifest is a correctness contract: it lists every query-visible
document type the operation can mutate directly or indirectly. Services must use
these constants instead of inline arrays.

| Operation class | Manifest |
|---|---|
| Store create or update | `store` |
| Store soft-delete cascade | `store`, `section`, `item`, `list`, `listItem` |
| Section create, update, or reorder | `section` |
| Section delete with item reassignment | `section`, `item` |
| Catalog item update | `item` |
| List create, start shopping, or cancel shopping | `list` |
| List-item add or restore, including catalog-item creation or update | `item`, `listItem` |
| List-item toggle, quantity update, or soft-delete | `listItem` |
| List completion with catalog purchase-stat updates | `list`, `item`, `listItem` |
| Household create, rename, leave, or member removal | `household` |
| Household soft-delete cascade or invitation join | all collections |

The outbox flusher sends the same REST mutations, so it does not need a separate
broadcast path. Because the server does not suppress self-notification, the
mutating tab also receives `SYNC_CHANGED`; the resulting refetch is safe while a
`select` overlay is still projecting pending commands.

### Collection → query roots

`invalidateSyncCollections()` (`apps/web/src/core/query/query-keys.ts:61-88`)
maps each collection to broad query roots:

| Collection | Invalidated roots |
|---|---|
| `household` | `households`, `household-overview` |
| `store` | `stores`, `household-overview` |
| `section` | `sections`, `stores`, `household-overview` |
| `item` | `items`, `sections` |
| `list` | `lists` |
| `listItem` | `lists`, `items` |

Broad roots intentionally cover nested detail keys, so a `list` change also
refreshes `lists/detail/{id}`.

### Household removal

`notifyHouseholdRemoved()` sends `HOUSEHOLD_REMOVED` to the affected user
(`apps/server/src/sync/sse-broadcast.service.ts:51-60`). It is called when a
member leaves, is removed, or the household is deleted
(`apps/server/src/households/households.service.ts:145,178,219`).

On the client, `handleHouseholdRemoved()` calls `purgeHouseholdQueries()` to
remove the household record, its stores, and every derived catalog/section/list
cache (`apps/web/src/core/sse/event-stream.ts:138-148`). `ForegroundSyncInvalidator`
also calls `engine.purgeHouseholdFromOutbox(householdId)` so queued edits for the
revoked household are never replayed (`apps/web/src/routes/__root.tsx:324-339`).

## Failure and Recovery Model

- Broadcast writes are fire-and-forget and are not retried. A disconnected client
  catches up when it next opens the stream and invalidates the whole cache.
- `EventSource` errors close the source and schedule a reconnect after 5 seconds
  (`event-stream.ts:181-184`).
- A missing heartbeat/message for 20 seconds has the same effect as an error
  (`event-stream.ts:106-113`).
- When the tab becomes hidden, the client closes the source. When it becomes
  visible again, it invalidates every query and reconnects
  (`event-stream.ts:187-207`).
- The client treats malformed `SYNC_CHANGED` payloads as a safe all-cache
  invalidation rather than silently leaving data stale
  (`event-stream.ts:47-58,128-136`).
- A reconnect is skipped while the document is hidden, so a hidden tab cannot
  accumulate reconnect churn (`event-stream.ts:115-122`).

## Security

The standard API uses bearer authorization. The SSE endpoint additionally accepts
a JWT query parameter because browser `EventSource` cannot attach custom headers.
Query-token handling is restricted to the sync stream path in `AuthGuard`
(`apps/server/src/auth/auth.guard.ts:96-118`); it must not be extended to other
endpoints.

## Tests

- `apps/server/test/sync/sse-broadcast.spec.ts` verifies fan-out to every
  household member and every same-user connection.
- `apps/server/test/sync/sse-notify.spec.ts` verifies REST manifests for store
  cascades, section reassignment, list-item catalog effects, and list completion
  effects.
- `apps/web/src/core/sse/__tests__/event-stream.test.ts` verifies foreground-only
  connect/close, the 20-second watchdog, reconnect timing, collection routing,
  malformed-payload fallback, and `HOUSEHOLD_REMOVED` purge with fake timers.
- `apps/e2e/tests/revocation.spec.ts` verifies the end-to-end revocation purge.

## Non-Goals

- Cross-process fan-out or durable event replay.
- Per-connection self-notify suppression. Implementing it safely would require a
  client connection ID and proof that the mutation response contains every
  canonical server field.
- Backpressure management or retrying failed response writes.
- An end-to-end multi-browser suite. Server integration and web stream tests
  cover the protocol; a manual two-tab check remains useful before a release that
  changes this transport.
