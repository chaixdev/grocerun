# Constraints: Local-First and Sync

Binding constraints governing Grocerun's RxDB/IndexedDB client cache and NestJS/SQLite sync protocol (see [sync architecture diagram](../diagrams/sync-architecture.puml) and [`rxdb-sync-protocol.md`](../technical-design/rxdb-sync-protocol.md)).

## Fixed Boundaries

- **Narrow local-first write scope (`item` and `listItem` only).** Only `item` and `listItem` register client push handlers (`apps/web/src/core/rxdb/database.ts`) and server push handlers (`apps/server/src/sync/sync.service.ts`). `household`, `store`, `section`, and `list` are strictly server-authoritative via REST and pull-only in RxDB.
- **Explicit per-collection replication.** Each of the 6 collections defines its own `startXReplication` and `resyncX` wiring (`apps/web/src/core/rxdb/database.ts`) — unifying them into a shared factory caused a Milestone 7 request storm and is disallowed.
- **Account-scoped IndexedDB databases (`GRO-ADR-007`, `GROCERUN-62`).** Local databases are named `grocerun-{accountKey}-v9` via `accountScopedDbName()` (`apps/web/src/core/rxdb/database.ts`), and switching accounts tears down the prior database so user data never leaks across browser sessions.
- **Server-authoritative timestamps and `COMPLETED` immutability (`GROCERUN-63`, `GROCERUN-64`).** Push writes receive server-assigned `updatedAt` timestamps and reject mutations on `COMPLETED` lists with `LIST_COMPLETED` tombstone conflicts rather than throwing HTTP errors (`apps/server/src/sync/collections/list-item-sync.ts`).
- **30-day server tombstone retention window (`apps/server/src/sync/sync-helpers.ts:4`; `GROCERUN-68` targeted 15 days).** `TOMBSTONE_WINDOW_MS` retains soft-deleted rows for 30 days on pull; devices offline beyond the retention window must rebase via full re-pull rather than relying on incremental deleted tombstones.
- **Deterministic `(updatedAt, id)` checkpoint pagination.** All 6 synced Prisma models carry `@@index([updatedAt, id])` (`apps/server/prisma/schema.prisma`) so pull pagination (`apps/server/src/sync/sync-helpers.ts`) never drops rows sharing a timestamp.
- **SQLite single-writer deployment database.** Production and integration tests run on SQLite (`apps/server/prisma/schema.prisma:11`) with WAL mode; concurrent multi-step writes must stay bounded inside short Prisma `$transaction` blocks.
- **No Service Worker cache for sync data.** Offline persistence relies solely on IndexedDB via Dexie; app shell caching/PWA installability (`vite-plugin-pwa`) is tracked separately in [`specs/BACKLOG.md`](../../specs/BACKLOG.md).

## Open Items

- Membership revocation cleanup durability across offline restarts (`GROCERUN-65B`).
- Background hidden-tab polling throttling when SSE disconnects (`apps/web/src/core/rxdb/database.ts`).
- Multi-item concurrent-add transaction atomicity (`addItem` find-or-create).
