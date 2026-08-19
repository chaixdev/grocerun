# Grocerun Project Status

## Executive Summary

Grocerun is a **local-first household grocery list app**. The 5-phase migration from Next.js monolith to Vite SPA + NestJS backend is **complete** and **v1.0.0 shipped** on June 17, 2026. The current focus is a **post-1.0 architecture simplification programme** (GROCERUN-48/62–73).

---

## Project Vision

Grocerun enables households to collaboratively manage shopping lists with offline-first sync. All reads come from local RxDB (IndexedDB); writes go local-first, then sync to the server via push/pull/stream with SSE real-time broadcast.

### Core Objectives

1. **Local-First Architecture**: Offline-first functionality with RxDB for local storage
2. **Real-time Sync**: Bidirectional sync between local RxDB and cloud backend
3. **Collaborative Shopping**: Any household member can edit active lists (no exclusive lock)
4. **Maintainability**: Monorepo with independent deployable services
5. **Self-Hosting**: Single Docker container, SQLite, no external service dependencies

---

## Current Architecture

### Technology Stack

| Component | Technology | Version | Purpose |
|-----------|-----------|---------|---------|
| Frontend | Vite + React | 7.x / 19.x | SPA framework with RxDB local-first |
| Local DB | RxDB + Dexie.js | — | Offline-first reactive storage |
| Backend | NestJS | 11.x | Node.js REST + Sync API framework |
| Database | SQLite | — | Relational database (Prisma ORM) |
| ORM | Prisma | 7.2.0 | Database client and migrations |
| Auth | oidc-spa | 1.x | Google OIDC authentication (Google-only) |
| Node.js | Node.js | 22.21.1 | Runtime (managed via .nvmrc) |
| Workspace | NPM Workspaces | — | Monorepo management |
| Version | 1.0.0 | — | All workspace packages |

### Architecture Diagram

```mermaid
graph TD
    Browser["Browser (Vite SPA)"]
    RxDB["RxDB (IndexedDB)<br/>Local-first reactive store"]
    NestJS["NestJS (Port 3001)<br/>AuthGuard (JWT)<br/>REST controllers + Sync push/pull/stream<br/>Prisma Client"]
    DB["SQLite DB"]

    Browser -->|"Reactive queries"| RxDB
    Browser -->|"REST API (config/admin)"| NestJS
    RxDB -->|"Sync replication (push/pull/stream)"| NestJS
    NestJS --> DB
```

**Key characteristics:**
- **Local-first**: All reads from RxDB (IndexedDB); writes go local-first, then sync to server
- **Sync protocol**: Push/pull/stream per collection with SSE real-time broadcast
- **Auth**: Google OIDC via `oidc-spa`, JWT stored in memory, Bearer in API + sync connections
- **Offline support**: Reads always available from local DB; writes queue offline, sync on reconnect
- **Collaborative shopping**: Any household member can edit PLANNING/SHOPPING lists; COMPLETED is immutable
- **Soft-delete**: All 6 domain models use `deleted` + `deletedAt` columns

### Workspace Structure

```
grocerun/
├── apps/
│   ├── web/          # Vite SPA frontend (port 3000)
│   ├── server/       # NestJS 11 backend (port 3001)
│   ├── e2e/          # Playwright end-to-end tests
│   └── _shared/
│       └── dtos/     # Shared DTOs (Zod schemas)
├── wiki/             # Canonical documentation (truth)
│   ├── adr/          # 10 Architecture Decision Records
│   ├── architecture/ # System architecture docs
│   ├── rules/        # Coding standards & conventions
│   ├── technical-design/ # Feature-level technical mechanics
│   └── development/  # Developer guides & workflows
├── planning/         # Work-in-progress & speculative
│   ├── tickets/      # Active tickets, user stories, programme playbook
│   ├── brainstorm/   # Solution exploration
│   ├── reviews/      # Code review output
│   └── archive/      # Completed phase docs and historical plans
├── .opencode/        # Agent skills, commands, config
└── AGENTS.md         # Agent guide
```

---

## Migration Journey: Complete

All 5 phases of the evolutive migration are delivered:

| Phase | Status | Summary |
|-------|--------|---------|
| 1. Monorepo Foundation | ✅ Done | Restructured workspace, proxy, .nvmrc |
| 2. API Proxy Layer | ✅ Done | 37 server actions → REST API with JWT |
| 3. Client Fetch | ✅ Done | Client-side data fetching (React Query, later replaced by RxDB) |
| 4. RxDB Local-First | ✅ Done | Offline-first with push/pull/stream sync, SSE |
| 5. Sync Simplification | ✅ Done | 26 audit findings resolved, shared services extracted |

**v1.0.0 released** June 17, 2026 — 544 files changed, 10 ADRs, Docker deployment to ghcr.io.

Phase migration docs are archived in `planning/archive/phase-migration/`.

---

## Post-1.0 Architecture Simplification Programme

The active programme is defined in [`architecture-simplification-implementation-path.md`](architecture-simplification-implementation-path.md) — a 14-ticket ordering with entry/exit gates and parallel execution waves.

### Programme Graph

```mermaid
graph TD
    T64["64 Collaborative shopping ✅"]
    T68["68 Offline window & rebase ✅"]
    T69["69 Auth & session facade ✅"]
    T65A["65A Revocation contract ✅"]
    T63["63 Server ordered sync ✅"]
    T62["62 Account scoped RxDB ← NEXT"]
    T65B["65B Durable revocation teardown ⛔"]
    T71["71 Sync collection policy"]
    T70["70 Remove duplicate REST writes"]
    T72["72 REST to RxDB convergence"]
    T48["48 Simplified SSE"]
    T73["73 Replication safe completion"]
    T67["67 Cross system acceptance"]
    T66["66 Documentation reconciliation"]

    T64 --> T63
    T68 --> T63
    T64 --> T69
    T68 --> T65A
    T69 --> T62
    T65A --> T62
    T62 --> T65B
    T63 --> T71
    T71 --> T70
    T71 --> T72
    T69 --> T48
    T62 --> T48
    T65B --> T48
    T63 --> T48
    T71 --> T48
    T64 --> T73
    T68 --> T73
    T63 --> T73
    T70 --> T73
    T72 --> T73
    T48 --> T67
    T62 --> T67
    T63 --> T67
    T64 --> T67
    T65B --> T67
    T68 --> T67
    T69 --> T67
    T70 --> T67
    T71 --> T67
    T72 --> T67
    T73 --> T67
    T67 --> T66
```

### Programme Progress

| # | Ticket | Status | Notes |
|---|--------|--------|-------|
| 1 | GROCERUN-64 | ✅ Done | Collaborative shopping — exclusive lock removed, review approved |
| 2 | GROCERUN-68 | ✅ Done | Offline window & rebase policy in ADR 007 Refinements |
| 3 | GROCERUN-69 | ✅ Done | Auth/session facade — 3 CRITICAL review findings resolved, merged |
| 4 | GROCERUN-65A | ✅ Done | Revocation contract (Stage A) — destroy-on-shrink rule documented, no code |
| 5 | GROCERUN-63 | ✅ Done | Validated, server-ordered sync — Zod validation, server timestamps, typed conflicts |
| 6 | GROCERUN-62 | ← **Next** | Account-scoped RxDB isolation — plan written (`grocerun-62-account-scoped-rxdb.md`) |
| 7 | GROCERUN-65B | ⛔ Blocked | Durable revocation teardown (Stage B) — blocked by GROCERUN-62 |
| 8 | GROCERUN-71 | — | Server sync collection policy |
| 9 | GROCERUN-70 | — | Remove duplicate REST writes |
| 10 | GROCERUN-72 | — | REST-to-RxDB convergence |
| 11 | GROCERUN-73 | — | Replication-safe completion |
| 12 | GROCERUN-48 | — | Simplified SSE |
| 13 | GROCERUN-67 | — | Cross-system acceptance |
| 14 | GROCERUN-66 | — | Documentation reconciliation |

### Additional Post-1.0 Work (Outside Programme)

| Ticket | Branch | Status | Summary |
|--------|--------|--------|---------|
| GROCERUN-51 | `feat/grocerun-51-validated-config` | 🔁 Needs changes | Zod-validated config module — needs `@Injectable()` ConfigService |
| GROCERUN-61 | `fix/sse-transport-overfetch` | 🔁 Needs changes | SSE collection-aware routing — 3 HIGH regressions found |
| GROCERUN-14 | — | 🔲 Planned | Photo field on shopping list items (brainstorm promoted to ticket) |

---

## User Story Status

| Status | Stories |
|--------|---------|
| ✅ Implemented | US-3 (Household Collaboration), US-6 (Responsive Shell), US-8 (Store Management) |
| ⚠️ Partial | US-7 (Dashboard — archived lists pending), US-10 (Settings — profile/theme pending) |
| 🔲 Planned | US-1 (Autocomplete), US-2 (Common Items), US-5 (Mobile Qty Editing), US-9 (Shopping Lifecycle) |
| 🔲 Deferred | US-4 (In-Trip Config) |

See [`user-stories/README.md`](user-stories/README.md) for details.

---

## Environment Setup

**Node.js Version:** 22.21.1 (managed via `.nvmrc` in project root)

```bash
# From project root
nvm use          # Activates Node 22.21.1
npm install      # Install dependencies
npm run dev      # Starts Vite SPA (:3000) + NestJS (:3001) via concurrently
npm test         # Run all tests
npm run lint     # Run linting
npm run e2e:run -w e2e  # Playwright journeys (requires `npm run dev` first)
```

### Environment Variables

**apps/web/.env:**
```
DATABASE_URL="file:./dev.db"
```

**apps/server/.env:**
```
DATABASE_URL="file:./dev.db"
PORT=3001
```

### Database State

**Current database:** `apps/server/dev.db` (SQLite, owned by NestJS/Prisma)

**Schema:** 11 models
- Auth: User, Account, Session, VerificationToken (managed by JWT + Prisma)
- Domain: Household, Store, Section, Item, List, ListItem, Invitation

---

## Key Files & Locations

### Documentation
- [`planning/tickets/PROJECT-STATUS.md`](PROJECT-STATUS.md) — This file
- [`planning/tickets/architecture-simplification-implementation-path.md`](architecture-simplification-implementation-path.md) — Active programme playbook
- [`planning/tickets/user-stories/README.md`](user-stories/README.md) — User story index
- [`wiki/adr/`](../../wiki/adr/) — 10 Architecture Decision Records
- [`wiki/rules/coding-standards.md`](../../wiki/rules/coding-standards.md) — Canonical coding standards
- [`wiki/development/agentic-workflow.md`](../../wiki/development/agentic-workflow.md) — AI agent SOP

### Core Code — Frontend (`apps/web/`)
- `src/core/rxdb/` — RxDB schemas, database singleton, replication config
- `src/core/auth/` — Auth facade (session, oidc, token-cache)
- `src/core/lib/api.ts` — REST API client (Bearer JWT, config/admin ops)
- `src/features/` — Feature components + local-first hooks
- `src/components/` — Shared UI components + providers

### Core Code — Backend (`apps/server/`)
- `src/sync/` — Sync engine (push/pull/stream + SSE broadcast)
- `src/sync/collections/` — Per-collection sync handlers
- `src/shared/` — Shared services (AccessService, CascadeSoftDelete, NotificationService)
- `src/auth/` — JWT validation, auth guard
- `prisma/schema.prisma` — Database schema

---

## Testing

- **E2E suite**: 3 Playwright journey specs (14/14 passing, Chromium)
- **Unit/integration**: 100+ tests across server, web, and DTO packages
- **Testing strategy**: Vitest pyramid for domain logic + Playwright journeys for critical flows (ADR 008)
- **CI**: `test.yml` on every PR/push, `playwright-nightly.yml` scheduled

---

## ADRs

| # | Title | Status |
|---|-------|--------|
| 001 | Phase 2 API Approach | Active |
| 002 | Evolutive Architecture | Active |
| 003 | JWT Authentication | Active |
| 004 | Inverted Feature Flags | Active |
| 005 | E2E Testing with Playwright + Vitest | Superseded by 008 |
| 006 | Phase 3 Auth Strategy | Active |
| 007 | Phase 4 Local-First Strategy | Active (refined by GROCERUN-68) |
| 008 | Testing Strategy Revision | Active |
| 009 | Mobile Auth Session Restoration | Active |
| 010 | Validated Config Module | Active |

---

## Next Steps

1. **GROCERUN-62** — Implement account-scoped RxDB isolation (plan written, next in programme)
2. **GROCERUN-51** — Address MEDIUM review findings (injectable ConfigService, config tests)
3. **GROCERUN-61** — Address 3 HIGH review findings (user exclusion, collection manifest gaps, heartbeat)
4. **Programme continuation** — GROCERUN-62 → 65B → 71 → 70 → 72 → 73 → 48 → 67 → 66
5. **Product features** — US-1 (Autocomplete), US-2 (Common Items), US-5 (Mobile Qty Editing), US-9 (Shopping Lifecycle), GROCERUN-14 (Photo field)

---

**Last Updated:** August 19, 2026