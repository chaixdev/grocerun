# Grocerun Agent Guide

## Sources of Truth

Read these first when orienting or planning work:

- `docs/README.md` — Canonical engineering documentation taxonomy (`adr/`, `constraints/`, `functional-requirements/`, `technical-design/`, `diagrams/`, `external/`, `glossary.md`)
- `docs/methodology.md` — Active 6-step SDDLC workflow, gates, and commit boundaries
- `specs/README.md` — Per-task workspace layout (`specs/<YYYYMMDD>-<slug>/`)
- `specs/BACKLOG.md` — Unstarted work items and active programme sequencing

## Documentation Boundary (`docs/` vs `wiki/` vs `specs/`)

| Root | Purpose & Audience | Rule |
|---|---|---|
| `docs/` | **Internal engineering truth** (developers & coding agents) | Promoted via Step 5 (`docs-promote`) + `docs-reviewer` |
| `wiki/` | **External-facing guides** (end users & self-hosters: `app-features.md`, `self-hosting.md`) | Never put ADRs, coding rules, or technical designs here; updated via Step 5 when UI flows or Docker/env setup change |
| `specs/` | **Per-task workspaces & backlog** (`spec.md`, `plan.md`, `code-review.md`, `BACKLOG.md`) | Task material only; never cited as canonical system truth |

Coding conventions live in `.opencode/skills/coding-standards/` (loaded per touched concern track), not in `docs/` or `wiki/`.

## Build, Test, Run

```bash
nvm use                          # Node 22 (from .nvmrc)
npm install                      # Install workspace dependencies
npm run dev                      # Start Vite SPA (:3000) + NestJS API (:3001)
npm run lint                     # ESLint across workspaces (runs in CI)
npm run typecheck                # tsc --noEmit across workspaces
npm test                         # Vitest unit/integration suites: server + web + @grocerun/dto (runs in CI)
npm run build                    # Build all packages
npm run e2e:run -w e2e           # Playwright E2E journeys (local-only; requires `npm run dev` first)
```

## Subagent Roster & Workflow Skills

- Use `.opencode/skills/orchestrator/SKILL.md` for SDDLC step routing across `@explorer`, `@librarian`, `@fixer`, `@designer` (UI/UX), `@oracle`, and the read-only reviewers in `.opencode/agents/` (`plan-reviewer`, `code-reviewer`, `docs-reviewer` — falling back to `@oracle` if restricted by global plugin config).
- Never commit, push, or merge from subagents. `git push` and remote changes are off-limits.

## Project Layout

```text
grocerun/
├── apps/
│   ├── web/              # Vite 6 + React 19 + TanStack Router + RxDB/Dexie SPA (:3000)
│   ├── server/           # NestJS 11 + Prisma 7 + SQLite API + SSE (:3001)
│   ├── e2e/              # Playwright E2E journeys
│   └── _shared/dtos/     # Shared Zod schemas (@grocerun/dto)
├── docs/                 # Canonical engineering truth
├── wiki/                 # External-facing user & self-hosting guides
├── specs/                # Per-task SDDLC workspaces + BACKLOG.md
├── deploy/               # Deployment & local OIDC compose manifests
└── .opencode/            # OpenCode V2 agents & SDDLC skills
```

## Key Invariants

- Monorepo boundary: runnable apps never import from each other (shared contracts live in `apps/_shared/dtos/` as `@grocerun/dto`).
- All API boundaries validate with Zod; `strict: true` in every `tsconfig.json`.
- Soft-delete on domain models (`Household`, `Store`, `Section`, `Item`, `List`, `ListItem`) — Prisma queries filter `deleted: false` (`Invitation` uses status lifecycle instead).
- Auth: OIDC via `oidc-spa` (`@/core/auth` facade on web; `AuthGuard` + JWKS on server); Bearer tokens in memory with bounded mobile restoration cache.
- Local-first: UI reads from RxDB (`grocerun-{accountKey}-v9`); `item` and `listItem` push/pull via RxDB sync; `household`, `store`, `section`, `list` mutate via REST and pull via RxDB + SSE resync.
