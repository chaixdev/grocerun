---
name: coding-standards
description: Repo-specific coding conventions for Grocerun (Vite 6 + React 19 + TanStack Router + TanStack Query v5 + FIFO Outbox + Workbox PWA + NestJS 11 + Prisma 7/SQLite + Zod DTOs + oidc-spa), split by concern track (A–H). Read only the topic file(s) matching what's touched via the dispatch table below.
---

# Coding Standards

Dispatcher, not a document to read end-to-end. Read only the track file(s) relevant to the files you are modifying or reviewing.

| Topic | File | Load when... | `impl-review` track |
|---|---|---|---|
| Error handling | `error-handling.md` | Changing business logic, null/error handling, NestJS exceptions, outbox permanent-rejection handling, or fire-and-forget broadcasts | A |
| Sync & concurrency | `sync-concurrency.md` | Changing the persisted query cache, `outbox-engine.ts`, SSE invalidation, idempotent replay, or offline recovery | B |
| Data & persistence | `data-persistence.md` | Changing Prisma queries, `$transaction`, soft-delete cascades, SQLite migrations, or client query-cache/outbox persistence | C |
| REST API & DTOs | `rest-api-dtos.md` | Changing NestJS controllers, `apps/_shared/dtos/` Zod schemas, validation pipes, or HTTP response shapes | D |
| React UI & UX | `react-ui.md` | Changing `apps/web/src/routes/`, `features/`, `components/`, hooks (`useQuery`, `useMutation`), or forms | E |
| Security & auth | `security-auth.md` | Changing `core/auth/`, `oidc-spa`, `AuthGuard`, `AccessService`, logging, secrets/env config, or SSE auth | F |
| Structure & quality | `structure-quality.md` | Changing module/monorepo boundaries, `tsconfig`, ESLint, bundle deps, CI checks, or refactoring classes/hooks | G |
| Domain modeling | `domain-modeling.md` | Changing `Household`, `Store`, `Section`, `Item`, `List`/`ListStatus`, `ListItem`, or `Invitation` lifecycle/invariants | H |

## For `impl-review`

Use this table in Phase 1 to gate in relevant tracks (Tracks A and G plus `test-design` Track T always run for code changes; Tracks B–F and H run when their surface is touched).

## For `implement` (`@fixer` / `@designer`)

Read only the 1–3 track files matching the slice surface before writing code.
