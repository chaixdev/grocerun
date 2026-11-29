# docs/diagrams/

Shared PlantUML (`.puml`) views referenced by multiple documents or capturing system-level C4/domain/deployment structure.

Each `.puml` file starts with a comment (`' Reflects: ...`) naming the repository files it mirrors. Single-document sequence or state diagrams stay inline as fenced `plantuml` blocks inside their owning doc; imported diagrams belong in [`../external/`](../external/README.md).

## Diagrams

| Diagram | Shows | Cited by |
|---|---|---|
| [`system-overview.puml`](./system-overview.puml) | SPA with TanStack Query cache, FIFO outbox and Workbox PWA, NestJS API/idempotency/SSE, Prisma/SQLite, OIDC, and single-container runtime | [`docs/constraints/`](../constraints/auth-and-deployment.md), [`GRO-ADR-011`](../adr/gro-adr-011-tanstack-query-outbox-pwa.md) |
| [`domain-model.puml`](./domain-model.puml) | Core Prisma domain ER model (`Household`, `Store`, `Section`, `Item`, `List`, `ListItem`, `Invitation`, `User`, `Account`) plus the non-relational `ProcessedCommand` idempotency ledger | [`docs/functional-requirements/`](../functional-requirements/README.md), [`docs/technical-design/soft-delete-cascade.md`](../technical-design/soft-delete-cascade.md) |
| [`sync-architecture.puml`](./sync-architecture.puml) | Persisted TanStack Query cache, five-command FIFO outbox with `Idempotency-Key` replay, pure `select` overlay, foreground-only SSE invalidation, and Workbox app-shell caching | [`docs/constraints/local-first-and-sync.md`](../constraints/local-first-and-sync.md), [`GRO-ADR-011`](../adr/gro-adr-011-tanstack-query-outbox-pwa.md) |
