# docs/technical-design/

Technical design documents explain the implemented mechanics behind Grocerun features: state machines, call sequences, layer boundaries, and failure handling. They follow the code and cite `file:line` locations.

For system-wide constraints see [`docs/constraints/`](../constraints/README.md); for observable behaviour see [`docs/functional-requirements/`](../functional-requirements/README.md); for shared diagrams see [`docs/diagrams/`](../diagrams/README.md).

## Current Documents

| Document | Topic |
|---|---|
| [`shopping-list-state-machine.md`](./shopping-list-state-machine.md) | `PLANNING → SHOPPING → COMPLETED` lifecycle, collaborative transitions, and one-active-list-per-store invariant |
| [`outbox-and-query-sync.md`](./outbox-and-query-sync.md) | Persisted TanStack Query cache, FIFO command outbox, pure `select` overlay, canonical ID remapping, and server idempotency |
| [`soft-delete-cascade.md`](./soft-delete-cascade.md) | Soft-delete pattern, cascade deletion order, and restore-on-create convergence |
| [`dto-api-validation.md`](./dto-api-validation.md) | Zod-based DTO validation pipeline from `@grocerun/dto` through `ZodValidationPipe` to controllers |
| [`household-invitation-lifecycle.md`](./household-invitation-lifecycle.md) | Invitation token lifecycle, status state machine, and lazy expiry |
| [`sse-resync-broadcast.md`](./sse-resync-broadcast.md) | Foreground-only SSE invalidation (`SseSyncBroadcastService` + `SseBroadcastService`), connection lifecycle, and event types |
| [`auth-restoration.md`](./auth-restoration.md) | Durable cached identity, offline auth shell, session restoration, bounded token-cache fallback, and logout guard |
| [`offline-persistence.md`](./offline-persistence.md) | Account-scoped TanStack Query cache and outbox IndexedDB stores, legacy cleanup, PWA app-shell caching, and local data clearing |
