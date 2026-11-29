# Grocerun Architecture Decisions

Authored Architecture Decision Records for Grocerun (`GRO-ADR-001` onward). ADRs are **superseded in place** with a `Status` pointer rather than deleted, so historical reasoning stays auditable and inbound citations never break.

## Decision Log

| ADR | Title | Status | Summary |
|---|---|---|---|
| [GRO-ADR-001](./gro-adr-001-phase2-api-approach.md) | Phase 2 API Approach — Simple REST over Code Generation | Accepted *(historical phase context)* | Simple REST + shared `@grocerun/dto` Zod schemas over OpenAPI codegen / tRPC. |
| [GRO-ADR-002](./gro-adr-002-evolutive-architecture.md) | Evolutive Architecture Migration Strategy | Accepted *(completed)* | Incremental 5-phase migration from Next.js monolith to Vite SPA + NestJS + RxDB. |
| [GRO-ADR-003](./gro-adr-003-jwt-authentication.md) | JWT Authentication for API Layer | Superseded | Phase 2 shared-secret JWT proxy; superseded by SPA OIDC (`GRO-ADR-009`). |
| [GRO-ADR-004](./gro-adr-004-inverted-feature-flags.md) | Inverted Feature Flags for Phase 2 Migration | Accepted *(completed)* | Incremental domain cutover flag pattern used during Phase 2 migration. |
| [GRO-ADR-005](./gro-adr-005-e2e-testing.md) | E2E Testing with Playwright + Vitest | Superseded by [GRO-ADR-008](./gro-adr-008-testing-strategy-revision.md) | Original Next.js-era ~30 E2E target; superseded by Vitest-dominant pyramid. |
| [GRO-ADR-005b](./gro-adr-005b-testing-tool-evaluation.md) | E2E Testing Tool Evaluation | Superseded by [GRO-ADR-008](./gro-adr-008-testing-strategy-revision.md) | Playwright vs Cypress evaluation from Next.js service-worker era. |
| [GRO-ADR-006](./gro-adr-006-phase3-auth-strategy.md) | Phase 3 Auth Strategy — Token Endpoint | Superseded | NextAuth-era token exchange; superseded by pure-SPA `oidc-spa` (`GRO-ADR-009`). |
| [GRO-ADR-007](./gro-adr-007-phase4-local-first-strategy.md) | Phase 4 Local-First Strategy | Superseded by [GRO-ADR-011](./gro-adr-011-tanstack-query-outbox-pwa.md) | Soft-delete tombstones, server-wins push conflicts, narrow local-first split (`item`/`listItem`), offline tombstone window (`30d` server constant / `15d` `GROCERUN-68` policy), collaborative shopping. Client replication mechanics retired; soft-delete and the server-authoritative split remain. |
| [GRO-ADR-008](./gro-adr-008-testing-strategy-revision.md) | Testing Strategy Revision — Vitest Pyramid | Accepted | Vitest unit + real-SQLite NestJS integration + RTL + small critical Playwright suite. |
| [GRO-ADR-009](./gro-adr-009-mobile-auth-session-restoration.md) | Mobile Auth Session Restoration | Accepted | `oidc-spa` primary + bounded `localStorage` fallback cache (`60s` skew, `30s` logout block). |
| [GRO-ADR-010](./gro-adr-010-validated-config-module.md) | Validated Config Module — Singleton, Not Nest DI | Accepted | Module-level validated `env` singleton (`apps/server/src/config.ts`) parsed at boot. |
| [GRO-ADR-011](./gro-adr-011-tanstack-query-outbox-pwa.md) | TanStack Query Cache, FIFO Command Outbox, and Workbox PWA | Accepted | Persisted per-account TanStack Query v5 cache (30d max age, 7d `gcTime`), five-command FIFO outbox with `Idempotency-Key` + 7d `ProcessedCommand` replay, pure `select` overlay, foreground-only SSE invalidation, and Workbox app shell. Supersedes `GRO-ADR-007` client replication. |

Splitting, renaming, or moving files never renumbers `GRO-ADR-NNN` keys.

## Imported Decisions

External/upstream decisions, if adopted, live under [`docs/external/adr/`](../external/README.md). No external ADRs are imported yet.

## Decision Relationships

```text
GRO-ADR-002 (Evolutive Migration)
├── GRO-ADR-001 (Simple REST + Zod DTOs)
├── GRO-ADR-004 (Inverted Feature Flags)
├── GRO-ADR-003 (Phase 2 JWT Proxy) ──superseded──▶ GRO-ADR-006 (Phase 3 Token) ──superseded──▶ GRO-ADR-009 (oidc-spa + Mobile Cache)
└── GRO-ADR-007 (Phase 4 Local-First RxDB + Soft-Delete + 15d Window / Collaborative Shopping) ──superseded──▶ GRO-ADR-011 (Persisted Query Cache + FIFO Outbox + PWA)

GRO-ADR-005 (E2E Testing) + GRO-ADR-005b (Tool Eval) ──superseded──▶ GRO-ADR-008 (Vitest Pyramid + Critical E2E)

GRO-ADR-010 (Validated Config Singleton at Server Boot)
```

## Related Documentation

- [`docs/README.md`](../README.md) — Documentation taxonomy
- [`docs/constraints/`](../constraints/README.md) — Binding system limits shaped by these ADRs
- [`docs/technical-design/`](../technical-design/README.md) — Implementation mechanics
