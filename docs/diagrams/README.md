# docs/diagrams/

Shared PlantUML (`.puml`) views referenced by multiple documents or capturing system-level C4/domain/deployment structure.

Each `.puml` file starts with a comment (`' Reflects: ...`) naming the repository files it mirrors. Single-document sequence or state diagrams stay inline as fenced `plantuml` blocks inside their owning doc; imported diagrams belong in [`../external/`](../external/README.md).

## Diagrams

| Diagram | Shows | Cited by |
|---|---|---|
| [`system-overview.puml`](./system-overview.puml) | SPA, RxDB/Dexie, NestJS API/SSE, Prisma/SQLite, OIDC, and single-container runtime | [`docs/constraints/`](../constraints/auth-and-deployment.md), [`docs/technical-design/`](../technical-design/README.md) |
| [`domain-model.puml`](./domain-model.puml) | Core Prisma domain ER model (`Household`, `Store`, `Section`, `Item`, `List`, `ListItem`, `Invitation`, `User`, `Account`) | [`docs/functional-requirements/`](../functional-requirements/README.md), [`docs/technical-design/soft-delete-cascade.md`](../technical-design/soft-delete-cascade.md) |
| [`sync-architecture.puml`](./sync-architecture.puml) | Local-first (`item`, `listItem`) vs server-authoritative REST (`list`, `section`, `store`, `household`), pull/push sync, and SSE resync | [`docs/constraints/local-first-and-sync.md`](../constraints/local-first-and-sync.md), [`docs/technical-design/rxdb-sync-protocol.md`](../technical-design/rxdb-sync-protocol.md) |
