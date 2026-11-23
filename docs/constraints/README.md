# docs/constraints/

Binding constraints that designs must satisfy: non-functional requirements, storage/sync limits, auth trade-offs, and deployment budgets. Unlike [functional requirements](../functional-requirements/README.md) (what the app does), constraints capture fixed boundaries and invariants.

## Constraints

- [Local-First and Sync Constraints](./local-first-and-sync.md): Authoritative collection split, SQLite single-writer bounds, 15-day tombstone window, and account-scoped IndexedDB isolation.
- [Auth and Deployment Constraints](./auth-and-deployment.md): Pure-SPA OIDC trade-offs, SSE query-token exception, single-container Docker packaging, and CI vs. local E2E boundaries.
