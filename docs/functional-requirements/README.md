# docs/functional-requirements/

Observable application behaviour (`GRO-FR-NNN`), grouped by domain capability. A requirement states *what* Grocerun does in stack-independent terms ("would still hold on another frontend or database"), while *how* it is implemented lives in [`docs/technical-design/`](../technical-design/README.md) and [`docs/adr/`](../adr/README.md).

Requirements are promoted from implemented tasks (`specs/<slug>/spec.md`) during Step 5 (`docs-promote`). Planned or unstarted backlog features live in [`specs/BACKLOG.md`](../../specs/BACKLOG.md).

## Organization

Identifiers (`GRO-FR-001`, `GRO-FR-002`, ...) are global and append-only — splitting or moving files never renumbers an existing ID.

## Capabilities

- [Household Collaboration](./household-collaboration.md) (`GRO-FR-001`–`GRO-FR-004`): Household ownership, single-use invitations, leaving/removal, and household isolation.
- [Store and Catalog Management](./store-and-catalog.md) (`GRO-FR-005`–`GRO-FR-007`): Store CRUD, ordered aisle sections, and store-scoped item catalog stats.
- [Shopping Lists and Local-First Execution](./shopping-lists.md) (`GRO-FR-008`–`GRO-FR-012`): Active list invariant, planning edits, collaborative shopping mode, trip completion, and offline/multi-account isolation.

See [`domain-model.puml`](../diagrams/domain-model.puml) for entity relationships.
