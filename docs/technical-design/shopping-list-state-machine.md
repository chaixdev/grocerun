# Shopping List State Machine

## Purpose

The shopping list state machine governs the lifecycle of a single shopping trip within
Grocerun. It enforces an ordering of operations: household members plan a list
collaboratively, optionally take it shopping, and finally complete the trip. The state
machine guarantees immutability of completed lists and preserves the invariant of one
active (non-completed) list per store.

## Scope and Non-Goals

### In scope

- The three states: `PLANNING`, `SHOPPING`, `COMPLETED` — their transitions, guards,
  and associated side effects.
- Collaborative shopping semantics: any household member can edit `PLANNING` or
  `SHOPPING` lists and transition between states.
- Mutation guards that block edits on `COMPLETED` lists.
- The one-active-list-per-store invariant enforced at list creation.
- SSE notification sent after each transition.
- Frontend mutation hooks that invalidate the affected query scopes after state
  transitions (plus an outbox drain before completion).

### Out of scope

- List item CRUD mechanics (toggle, quantity, add/remove) beyond their guard logic.
- Catalog item creation and auto-learning (see `apps/server/src/lists/lists.service.ts`).
- TanStack Query cache persistence, FIFO outbox replay, and SSE-driven invalidation
  (covered in [`docs/constraints/local-first-and-sync.md`](../constraints/local-first-and-sync.md)).
- Household invitation and membership checks (covered by `AccessService` — see
  `apps/server/src/shared/access.service.ts`).

## State Model

```plantuml
@startuml
[*] --> PLANNING : createList
PLANNING --> SHOPPING : startShopping
SHOPPING --> PLANNING : cancelShopping
SHOPPING --> COMPLETED : completeList
PLANNING --> COMPLETED : completeList
COMPLETED : immutable terminal state
@enduml
```

### State definitions

| State | Meaning |
|-------|---------|
| `PLANNING` | List is being prepared. Items can be added/removed/edited freely by any household member. |
| `SHOPPING` | Active shopping trip. Any household member can mutate items collaboratively. `cancelShopping` returns to `PLANNING`. |
| `COMPLETED` | Trip finished. Immutable terminal state — no further mutations allowed. `purchaseCount` incremented on checked catalog items. |

### Transition rules summary

| From | To | Method | Key guard | Side effects |
|------|----|--------|-----------|-------------|
| (new) | `PLANNING` | `createList` | One active list per store | SSE `list-mutation` |
| `PLANNING` | `SHOPPING` | `startShopping` | Status is `PLANNING` (no-op 200 if already `SHOPPING`) | SSE `list-mutation` |
| `SHOPPING` | `PLANNING` | `cancelShopping` | Status must be `SHOPPING` | SSE `list-mutation` |
| `SHOPPING` | `COMPLETED` | `completeList` | Status is not `COMPLETED` | Increments `purchaseCount`; sets `lastPurchased`; SSE `completedList` |
| `PLANNING` | `COMPLETED` | `completeList` | Status is not `COMPLETED` | Same as SHOPPING→COMPLETED |
| `COMPLETED` | (any) | — | Immutable terminal state | Blocked with 400 |

## Call Sequence

### PLANNING → SHOPPING (`startShopping`)

```plantuml
@startuml
participant "Frontend" as FE
participant "lists.service.ts" as SVC
FE->SVC: POST /lists/:listId/start-shopping
Note over SVC: 1. Verify store access (userId)
alt status is SHOPPING
SVC-->FE: { success: true } (idempotent no-op)
else status is COMPLETED or non-PLANNING
SVC-->FE: 400 Bad Request
else status is PLANNING
Note over SVC: 2. UPDATE list SET status='SHOPPING'
Note over SVC: 3. SSE: byStore(storeId, ['list'], 'list-mutation')
SVC-->FE: { success: true }
end
Note over FE: onSuccess: invalidateListScope()\n(list, lists(storeId), lists, householdOverview)
@enduml
```

### SHOPPING → COMPLETED (`completeList`)

```plantuml
@startuml
participant "Frontend" as FE
participant "OutboxEngine" as Engine
participant "lists.service.ts" as SVC
FE->Engine: drainOutboxForList(listId, 15_000)
alt offline or drain timeout
Engine-->FE: rejected — queued edits retained
else drained
FE->SVC: POST /lists/:listId/complete
Note over SVC: 1. Fetch list with items
Note over SVC: 2. Verify store access (userId)
alt status is COMPLETED
SVC-->FE: 400 Bad Request (code: LIST_COMPLETED)
else status is not COMPLETED
Note over SVC: 3. Transaction:\na. SET status='COMPLETED'\nb. for each isChecked item: incr purchaseCount, set lastPurchased
Note over SVC: 4. SSE: byStore(...)
SVC-->FE: { success: true }
end
end
Note over FE: onSuccess: invalidateListScope() + invalidateQueries(items)
@enduml
```

### SHOPPING → PLANNING (`cancelShopping`)

```plantuml
@startuml
participant "Frontend" as FE
participant "lists.service.ts" as SVC
FE->SVC: POST /lists/:listId/cancel-shopping
Note over SVC: 1. Fetch list
Note over SVC: 2. Verify store access (userId)
alt status is not SHOPPING
SVC-->FE: 400 Bad Request
else status is SHOPPING
Note over SVC: 3. UPDATE list SET status='PLANNING'
Note over SVC: 4. SSE: byStore(...)
SVC-->FE: { success: true }
end
@enduml
```

## Layer Boundaries

```plantuml
@startuml
package "Frontend (apps/web/)" {
[useStartShopping / useCancelShopping / useCompleteList\nuseLists.ts] as Hooks
}
package "Server (apps/server/)" {
[lists.controller.ts\n@Post(':listId/start-shopping') etc.] as Ctrl
[lists.service.ts\nGuards: verifyStoreAccess + status checks] as Svc
[shared/access.service.ts\nverifyStoreAccess() → HTTP exceptions] as Access
[Prisma ORM → SQLite] as DB
}
Hooks --> Ctrl : HTTP (Bearer JWT)
Ctrl --> Svc
Svc --> Access
Svc --> DB
@enduml
```

### Boundary rules

1. **Frontend never computes state.** It sends commands (REST POSTs); the server
   determines validity.
2. **State transitions are atomic.** All data writes for a transition happen in a
   single request/response cycle (`completeList` uses a Prisma `$transaction`).
3. **SSE notifications are fire-and-forget.** After a successful transition, the
   server emits to all connected clients for that store. If a client is offline, it
   converges on reconnect via foreground SSE re-subscribe plus query invalidation.
4. **Item mutations go local-first via the FIFO outbox.** The frontend uses
   `useMutation` for both list state transitions (online-only, wrapped in
   `requireOnline()`) and individual item toggles, quantity edits, and removals
   (enqueued as typed commands). Item commands are flushed head-of-line by the
   `OutboxEngine`, which drops a permanent `4xx` rejection (e.g. `LIST_COMPLETED`,
   `HOUSEHOLD_ACCESS_REVOKED`) and shows a rejection toast. The server enforces
   `COMPLETED` immutability and household membership on every REST request, so the
   single write path is always authoritative.

## Key Types and Objects

### Prisma model (`apps/server/prisma/schema.prisma:103-126`)

```prisma
model List {
  id        String     @id @default(cuid())
  name      String     @default("Shopping List")
  storeId   String
  store     Store      @relation(fields: [storeId], references: [id], onDelete: Cascade)
  status    ListStatus @default(PLANNING)
  createdAt DateTime   @default(now())
  updatedAt DateTime   @updatedAt
  deleted   Boolean    @default(false)
  deletedAt DateTime?
  items     ListItem[]
}

enum ListStatus {
  PLANNING
  SHOPPING
  COMPLETED
}
```

### Collaborative status semantics

Lists do not hold an exclusive user lock. Any verified household member can edit
items on a list while `list.status` is `PLANNING` or `SHOPPING`, and can trigger
`startShopping`, `cancelShopping`, or `completeList`. Once `list.status` becomes
`COMPLETED`, all list-item mutations and state transitions are rejected.

### DTOs and API contract

All state-transition endpoints accept no body and return:

```json
{ "success": true }
```

Error responses follow NestJS conventions:

```json
{
  "statusCode": 400,
  "message": "List must be in PLANNING state to start shopping",
  "error": "Bad Request"
}
```

### Frontend hooks

File: `apps/web/src/features/lists/hooks/useLists.ts:143-203`

| Hook | Endpoint | On success |
|------|----------|------------|
| `useStartShopping` | `POST /lists/:listId/start-shopping` | `invalidateListScope()` (list, lists(storeId), lists, householdOverview) |
| `useCancelShopping` | `POST /lists/:listId/cancel-shopping` | `invalidateListScope()` |
| `useCompleteList` | `POST /lists/:listId/complete` | `drainOutboxForList()` before the POST, then `invalidateListScope()` + `invalidateQueries(items)` |

## Failure Modes

| Scenario | Guard | Result | Source |
|----------|-------|--------|--------|
| `startShopping` on `SHOPPING` list | `list.status === 'SHOPPING'` | 200 `{ success: true }` (idempotent) | `lists.service.ts:403-405` |
| `startShopping` on `COMPLETED` list | `list.status === 'COMPLETED'` | 400 Bad Request | `lists.service.ts:407-409` |
| `completeList` on `COMPLETED` list | `list.status === 'COMPLETED'` | 400 Bad Request | `lists.service.ts:362-364` |
| `cancelShopping` on `PLANNING` list | `list.status !== 'SHOPPING'` | 400 Bad Request | `lists.service.ts:436-438` |
| `cancelShopping` on `COMPLETED` list | `list.status !== 'SHOPPING'` | 400 Bad Request | `lists.service.ts:436-438` |
| Toggle/update/remove on `COMPLETED` list | `list.status === 'COMPLETED'` | 400 Bad Request (`code: LIST_COMPLETED`) | `lists.service.ts` |
| Non-member accesses any endpoint | `verifyStoreAccess` | 403 Forbidden | `access.service.ts` |
| Non-existent list ID | `findFirst` returns null | 404 Not Found | Every method first checks existence |
| `createList` when active list exists | Returns existing list | 200 (not 201) | `lists.service.ts` |

### SSE notification failure

SSE notification (`this.sseSyncBroadcast.byStore(...)`) is fire-and-forget. If the SSE
connection is down for a particular client, that client converges on reconnect through
the foreground SSE re-subscribe and query invalidation. The server does not retry failed
SSE pushes.

## Tests and Verification Hooks

File: `apps/server/test/lists/state-machine.spec.ts`

### Test coverage

- `startShopping`: transitions `PLANNING` → `SHOPPING`; idempotent (200) when already `SHOPPING` (including by another household member); returns 400 for `COMPLETED` list.
- `completeList`: transitions `SHOPPING` → `COMPLETED` and `PLANNING` → `COMPLETED`; increments catalog `purchaseCount` and sets `lastPurchased`; returns 400 when already `COMPLETED`.
- `cancelShopping`: transitions `SHOPPING` → `PLANNING`; allows any household member to cancel; returns 400 when `PLANNING` or `COMPLETED`.
- `COMPLETED` immutability: toggle, addItem, updateQuantity, and removeItem are all blocked with 400.
- Collaborative shopping: any household member can toggle, update quantity, and remove items during `SHOPPING`.
- List retrieval returns correct status after each transition; 404 for non-existent list.

### Running tests

```bash
# Run just the state machine tests
npx vitest run apps/server/test/lists/state-machine.spec.ts

# Run all list-related tests
npx vitest run apps/server/test/lists/
```

### Test fixtures

Tests use a shared test harness (`apps/server/test/helpers.ts`):
- `createTestApp()` — boots a NestJS testing module with an isolated SQLite
  database.
- `seedBaseFixtures()` — creates a household, default user, and other seed data.
- `clearDomainData()` — wipes domain tables between tests (leaves seed fixtures
  intact).

Each test creates its own store and section to avoid cross-test pollution.

## Related Docs

- [Architecture: Domain Model](../diagrams/domain-model.puml) — Core entities
  and relationships (List, ListItem, Item, Store).
- [Architecture: Data Sync and Concurrency](../constraints/local-first-and-sync.md)
  — Persisted query cache, FIFO outbox replay, SSE-driven invalidation, and failure
  taxonomy mechanics.
- [Architecture: System Overview](../diagrams/system-overview.puml) — Broader
  system context for the SPA, API/server, and deployment.
- [ADR 004: Phase 2 API Approach (Simple REST + Zod)](../adr/gro-adr-001-phase2-api-approach.md)
  — Rationale for the REST API design used by these endpoints.
- [ADR 011: TanStack Query Cache, FIFO Command Outbox, and Workbox PWA](../adr/gro-adr-011-tanstack-query-outbox-pwa.md)
  — Rationale for the server-authoritative local-first architecture (supersedes
  GRO-ADR-007).
- `apps/server/src/lists/lists.service.ts` — All transition method implementations.
- `apps/server/src/shared/access.service.ts` — Store and household access guards.
- `apps/server/prisma/schema.prisma` — `List` and `ListStatus` schema definitions.
- `apps/server/test/lists/state-machine.spec.ts` — Integration tests.
- `apps/web/src/features/lists/hooks/useLists.ts` — Frontend mutation hooks.
