# docs/technical-design/

Technical design documents explain the implemented mechanics behind Grocerun features: state machines, call sequences, layer boundaries, and failure handling. They follow the code and cite `file:line` locations.

For system-wide constraints see [`docs/constraints/`](../constraints/README.md); for observable behaviour see [`docs/functional-requirements/`](../functional-requirements/README.md); for shared diagrams see [`docs/diagrams/`](../diagrams/README.md).

## Current Documents

| Document | Topic |
|---|---|
| [`shopping-list-state-machine.md`](./shopping-list-state-machine.md) | `PLANNING → SHOPPING → COMPLETED` lifecycle, collaborative transitions, and one-active-list-per-store invariant |
| [`rxdb-sync-protocol.md`](./rxdb-sync-protocol.md) | RxDB push/pull replication, `(updatedAt, id)` checkpoint pagination, conflict detection, SSE + polling fallback |
| [`soft-delete-cascade.md`](./soft-delete-cascade.md) | Soft-delete pattern, cascade deletion order, and restore-on-create convergence |
| [`dto-api-validation.md`](./dto-api-validation.md) | Zod-based DTO validation pipeline from `@grocerun/dto` through `ZodValidationPipe` to controllers |
| [`household-invitation-lifecycle.md`](./household-invitation-lifecycle.md) | Invitation token lifecycle, status state machine, and lazy expiry |
| [`sse-resync-broadcast.md`](./sse-resync-broadcast.md) | In-memory SSE broadcast service (`SseSyncBroadcastService` + `SseBroadcastService`), connection lifecycle, and event types |
| [`auth-restoration.md`](./auth-restoration.md) | Mobile session restoration, bounded `localStorage` token-cache fallback, and logout guard |
| [`offline-persistence.md`](./offline-persistence.md) | Account-scoped RxDB/Dexie IndexedDB storage, offline write queuing, connectivity recovery, and diagnostics |
