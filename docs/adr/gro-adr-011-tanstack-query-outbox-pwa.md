# GRO-ADR-011: TanStack Query Cache, FIFO Command Outbox, and Workbox PWA

**Status:** Accepted  
**Date:** 2026-11-23  
**Deciders:** Development Team  
**Context:** Replace the RxDB local-first replica with a single REST authority  
**Supersedes:** [GRO-ADR-007](./gro-adr-007-phase4-local-first-strategy.md)

---

## Context

[GRO-ADR-007](./gro-adr-007-phase4-local-first-strategy.md) made the browser a full
replicating database: six RxDB collections mirrored server tables into IndexedDB and
push/pull replication kept them convergent. The decision assumed most domain edits were
local-first, but Grocerun's actual boundary is narrower:

- `Household`, `Store`, `Section`, and `List` are server-authoritative and already mutate
  exclusively through REST.
- Only `Item` and `ListItem` need offline tolerance ("check off items in a grocery aisle
  with flaky signal").

Paying the full distributed-database tax for two offline-capable entities produced:

1. **Two write paths for the same rows.** REST (`ListsService`/`ItemsService`) and RxDB
   sync push had to duplicate `LIST_COMPLETED`, membership, restore-on-create, and
   `deleted: false` guard rails.
2. **Non-transactional client writes.** Adding an item wrote `items` and `listItems`
   separately, so a failure between the two writes relied on eventual reconciliation.
3. **Whole-document conflict false positives.** Two users editing independent fields of
   one `ListItem` were rejected as `CONCURRENT_EDIT` because push compares the document's
   `assumedMasterState`.
4. **Ongoing sync-engine and migration tax.** Checkpoint pagination, a 30-day tombstone
   window, `v9` Dexie schema migrations, and a hardening backlog existed solely to keep the
   replica consistent.
5. **No offline cold boot.** A reload while offline failed because static app assets were
   never cached.

Future features (trip history, activity feed, item photos, zero-auth sharing) also do not
fit an eager six-collection replica. The architecture is therefore re-decided before the
remaining RxDB hardening tickets were executed.

---

## Decision

Grocerun becomes a **server-authoritative transactional app with offline-tolerant reads
and a durable queue of user intents** (CQRS-lite), not a peer-to-peer replica.

### 1. Reads: persisted TanStack Query cache

- One `QueryClient` uses `networkMode: 'offlineFirst'`, `staleTime: 30s`, and `gcTime: 7d`
  (`apps/web/src/core/query/query-client.ts:14-25`).
- The cache is persisted per account in IndexedDB via `idb-keyval` under
  `grocerun-tq-cache-{accountKey}` (`apps/web/src/core/query/persister.ts:17-25`), so one
  account can never hydrate another account's data.
- Persisted entries older than **30 days** are discarded and refetched, which is what
  bounds long-offline recovery now that no tombstone window exists
  (`apps/web/src/core/query/persister.ts:96-99`,
  `apps/web/src/core/query/query-client.ts:16`).
- The build timestamp is the persistence `buster`, so a deploy invalidates stale cache
  shapes (`apps/web/src/core/query/persister.ts:20-21`); mutations are never dehydrated
  because the outbox is the single durable write queue
  (`apps/web/src/core/query/query-client.ts:34-37`).
- `PersistQueryClientProvider` wires the account key, persister, buster, and max age in
  the root layout (`apps/web/src/routes/__root.tsx:300-320`).

### 2. Writes: optimistic overlay + persistent FIFO command outbox

Offline-tolerant mutations are exactly five typed commands — `ADD_ITEM`, `TOGGLE_ITEM`,
`UPDATE_QUANTITY`, `REMOVE_ITEM`, `UPDATE_ITEM`
(`apps/web/src/core/outbox/types.ts:13-18`). Each command carries the owning `listId` and
`householdId` so drain-before-complete and revocation purge can target it
(`apps/web/src/core/outbox/types.ts:61-73`).

- The queue is one account-scoped IndexedDB array under
  `grocerun-outbox-{accountKey}-v1` (`apps/web/src/core/outbox/store.ts:22-30`); reads and
  writes are serialized through an in-memory promise chain so callers never observe a torn
  queue (`apps/web/src/core/outbox/store.ts:146-154`).
- Flush is **strict head-of-line sequential** (never `Promise.all`) inside a multi-tab
  lock, so `ADD_ITEM` always commits before a queued `TOGGLE_ITEM` targets it
  (`apps/web/src/core/outbox/outbox-engine.ts:347-395`).
- Each request sends `Idempotency-Key: <command.id>` (`apps/web/src/core/outbox/outbox-engine.ts:94-96`).
- `5xx`, `401`, `408`, `429`, and network failures keep the command at the head and retry
  with capped exponential backoff, 1s up to 30s
  (`apps/web/src/core/outbox/outbox-engine.ts:33-34,196-210`). Permanent `4xx` rejections
  drop only that command, notify the UI for a toast, and invalidate affected queries
  (`apps/web/src/core/outbox/outbox-engine.ts:371-381`).
- When `ADD_ITEM` merges or restores a canonical server row with different client IDs, the
  remaining queue is rewritten to the canonical IDs in the same persistence write
  (`apps/web/src/core/outbox/store.ts:239-252`,
  `apps/web/src/core/outbox/outbox-engine.ts:384-385`), preserving the
  add → toggle → quantity → remove chain.
- `drainOutboxForList(listId, timeoutMs)` is the bounded pre-flight for Complete Trip
  (`apps/web/src/core/outbox/outbox-engine.ts:422-452`); `purgeHouseholdFromOutbox` drops
  a revoked household's queued edits (`apps/web/src/core/outbox/outbox-engine.ts:454-456`).
- Only one tab flushes at a time via `navigator.locks` with a renewing `localStorage`
  lease fallback; the lease is renewed while a long flush runs so cellular latency cannot
  let a second tab in (`apps/web/src/core/outbox/lock.ts:1-8,45,120-132`).

### 3. Optimistic projection: pure `select` overlay

The query cache always stores **raw server truth**. Pending commands are projected on top
by pure functions, `applyOutboxOverlay` for list details and `applyCatalogOverlay` for the
store catalog (`apps/web/src/core/outbox/overlay.ts:1-16,42,158`). Consequences:

- a pending edit is visible immediately;
- an SSE or focus refetch cannot overwrite an in-flight edit because the projection is
  recomputed over fresh server data;
- once a command leaves the queue the server value takes over with no cache/outbox drift.

This replaced the rejected `setQueryData` + `enabled: !hasPending` option, which paused
remote updates and risked drift across throttled IndexedDB saves.

### 4. Idempotent replay: `ProcessedCommand` ledger

- `ProcessedCommand` is keyed `@@id([userId, key])` with a `createdAt` index
  (`apps/server/prisma/schema.prisma:211-220`).
- `IdempotencyService` runs the handler inside the same Prisma `$transaction`; only `2xx`
  results are persisted, so a failed handler rolls back and never poisons the key
  (`apps/server/src/shared/idempotency.service.ts:67-100`). Existing rows replay the exact
  stored status and body (`:73-75,155-160`); a concurrent `P2002` on the compound key is
  re-read and replayed (`:102-112`).
- Results are retained for **7 days** and pruned lazily, throttled and fire-and-forget, so
  the ledger is bounded without adding request latency
  (`apps/server/src/shared/idempotency.service.ts:9,16,123-141`).
- The five offline mutations use it through `ListsService` / `ItemsService`
  (`apps/server/src/lists/lists.service.ts:236,411,456,501`,
  `apps/server/src/items/items.service.ts:33`).

### 5. Multi-device convergence: foreground-only SSE invalidation

The SSE stream survives; collection pull/push endpoints do not.

- Server keeps `GET /api/v1/sync/stream` (`apps/server/src/sync/sync.controller.ts:13-20`)
  and sends a named `HEARTBEAT` every 15s (`apps/server/src/sync/sync.controller.ts:32-36`).
- Client connects only while the tab is visible, closes on `document.hidden`, and
  reconnects plus invalidates on `visibilitychange`/`online`
  (`apps/web/src/core/sse/event-stream.ts:187-211`). A 20s inactivity watchdog forces a
  reconnect (`apps/web/src/core/sse/event-stream.ts:28,106-113`).
- `SYNC_CHANGED` collection names map to targeted `invalidateQueries` roots
  (`apps/web/src/core/query/query-keys.ts:39-86`,
  `apps/web/src/core/sse/event-stream.ts:128-136`); `HOUSEHOLD_REMOVED` purges that
  household's queries and outbox commands
  (`apps/web/src/core/sse/event-stream.ts:138-148`,
  `apps/web/src/core/outbox/outbox-engine.ts:318-336`).

### 6. Offline app shell: Workbox PWA

- `vite-plugin-pwa` runs `generateSW` + `autoUpdate` with `injectRegister: false` and
  `devOptions.enabled: false` (`apps/web/vite.config.ts:18-24`).
- Workbox precaches the built shell, ignores `webcrypto-liner*`, keeps
  `/api/*` `NetworkOnly` (API data is owned by the query cache), and runtime-caches the
  Docker-injected `/config.js` with `StaleWhileRevalidate`
  (`apps/web/vite.config.ts:25-47`).
- Registration is manual and deferred until `window.load`, skipping test mode and any
  OIDC `?code=&state=` callback so an `autoUpdate` reload can never abort the authorization
  code exchange (`apps/web/src/core/pwa/register.ts:1-8,40-53,60-79`,
  `apps/web/src/routes/__root.tsx:106-122`).

### 7. Offline cold boot with an expired token

A durable cached identity (`grocerun:auth-identity`) is stored separately from the fresh
JWT cache and is cleared only on explicit logout or an online refresh failure
(`apps/web/src/core/auth/token-cache.ts:20,55-92`). An already-authenticated user can
therefore open the app offline, read cached data, and queue edits even after the access
token expired; refresh/re-authentication runs before the outbox flushes once connectivity
returns (`apps/web/src/routes/__root.tsx:151-167`).

### 8. Isolation, teardown, and legacy cleanup

- Cache and outbox are account-scoped IndexedDB databases, so a second account sees
  nothing from the first.
- Revocation purges the household subtree and queued commands instead of replaying each
  into the same `403` (`apps/web/src/core/outbox/outbox-engine.ts:318-336`,
  `apps/web/src/core/query/query-keys.ts:100`).
- Pre-pivot `grocerun-*-v9` IndexedDB databases are deleted best-effort on account mount
  (`apps/web/src/core/query/legacy-cleanup.ts:15,39-60`,
  `apps/web/src/routes/__root.tsx:309-312`).
- Settings' **Clear local cache & resync** clears cache and outbox and notifies
  subscribers so the pending pill resets (`apps/web/src/core/query/legacy-cleanup.ts:78`,
  `apps/web/src/core/outbox/store.ts:289-296`).

### Command lifecycle

```plantuml
@startuml
state "PENDING" as P
state "IN_FLIGHT" as F
state "RETRY_WAIT" as R
state "SUCCEEDED\n(deleted)" as S
state "REJECTED\n(dropped + toast)" as X

[*] --> P : enqueue (persisted)
P --> F : online + FIFO head + lock acquired
F --> S : 2xx (or idempotent replay)
F --> R : network / 5xx / 401 / 408 / 429
R --> F : backoff elapsed or online event
F --> X : 400 / 403 / 404
@enduml
```

---

## Alternatives Considered

- **Keep RxDB and finish the hardening queue.** Rejected: it preserves two write paths,
  document-level conflict false positives, schema migrations, and the tombstone/checkpoint
  machinery, and still cannot boot offline without a service worker.
- **`setQueryData` plus `enabled: !hasPending` for optimistic UI.** Rejected: pauses
  incoming remote edits for the whole list while any command is queued and risks cache
  drift across throttled IndexedDB saves.
- **No idempotency table (client PKs + upsert heuristics).** Rejected: a retry after
  another member deletes the row produces a spurious `404` and a misleading rejection
  toast.
- **Rename the SSE endpoint to `/api/v1/events/stream`.** Rejected: pure churn across the
  Vite proxy, `AuthGuard` whitelist, and homelab/ops configuration with no behavioural
  gain.
- **Background sync / periodic polling.** Rejected by product constraint: hidden tabs must
  not stream or poll; convergence is foreground-only and resyncs on focus.

---

## Consequences

**Positive**

- One write authority: REST controllers, Zod DTOs, and `AccessService`. No duplicate guard
  rails in sync handlers.
- An offline add is one command executed in one server transaction, so `Item` + `ListItem`
  creation is atomic.
- Intent-level merging: independent field edits from two users both survive.
- No tombstone window, checkpoint cursor, or schema-migration ladder; a device offline for
  months simply refetches current truth.
- Cold offline reload works from the Workbox shell; queued edits survive reloads.
- Production main bundle fell `-21.7%` against the pre-pivot `1,085 kB` baseline after
  removing the RxDB/sync runtime.
- Future features (history, notifications, photos, public sharing) use the same query
  cache and command pipeline instead of new RxDB collections.

**Trade-offs and limits**

- **Head-of-line blocking is deliberate.** A command stuck on `5xx`/network blocks later
  commands for that account. Complete Trip avoids indefinite waiting with a bounded drain.
- **Permanent rejections discard that edit.** Any non-retryable `4xx` (for example `400`
  `LIST_COMPLETED`, `403` `MEMBERSHIP_REVOKED`, or `404`) drops that command; the user is
  told why and the UI snaps to server truth. Work is lost by design rather than looping.
- **Multi-tab cache writes are last-write-wins.** Tabs converge through SSE and focus
  invalidation; the outbox lock prevents duplicate replay, not duplicate cache writes.
- **No background sync.** If the tab is closed, queued commands flush on the next
  foreground session.
- **Bounded retention replaces unlimited history.** Cached queries are garbage-collected
  after 7 days of inactivity and persisted snapshots are discarded after 30 days
  (`apps/web/src/core/query/query-client.ts:15-16`,
  `apps/web/src/core/query/persister.ts:96-99`); the data is refetched, not lost.
- **`ProcessedCommand` rows live for 7 days.** A client retrying a command older than the
  retention window can duplicate a write; the outbox retries within seconds, not days, so
  this is acceptable.
- **Soft-delete is retained** ([GRO-ADR-007](./gro-adr-007-phase4-local-first-strategy.md) Decision 1) for domain auditability and
  restore-on-create; it is no longer the tombstone feed for client replication.

---

## Related Documentation

- [`docs/constraints/local-first-and-sync.md`](../constraints/local-first-and-sync.md) — binding limits for the cache, outbox, idempotency, SSE, and PWA shell
- [`docs/diagrams/sync-architecture.puml`](../diagrams/sync-architecture.puml) — client/server component view
- [`docs/diagrams/system-overview.puml`](../diagrams/system-overview.puml) — SPA, API, PWA, and single-container runtime
- [`docs/glossary.md`](../glossary.md) — FIFO Command Outbox, Pure Select Overlay, Durable Cached Identity
- [GRO-ADR-007](./gro-adr-007-phase4-local-first-strategy.md) — superseded RxDB local-first strategy
