# Pivot From RxDB Sync to TanStack Query + Persistent Cache + FIFO Outbox

> **Status:** Draft (ungrilled — run `.opencode/skills/refine-spec/SKILL.md` before planning)  
> **Context:** See [`architecture-rationale.md`](./architecture-rationale.md) for the full architectural comparison, diagrams, `specs/BACKLOG.md` impact analysis, and codebase blast-radius audit.

## Context

Grocerun currently uses RxDB (`grocerun-{accountKey}-v9`) + custom pull/push sync (`apps/server/src/sync/`) for local-first reads and `item`/`listItem` writes, while the remaining 4 domain entities (`Household`, `Store`, `Section`, `List`) already mutate via REST. This split creates dual write paths, non-transactional `addItem` writes, whole-document conflict false rejections, and an unstarted 6–7 ticket RxDB hardening queue (`GROCERUN-65B, 70, 71, 72, 73, 48`).

This specification covers replacing RxDB replication with **TanStack Query + IndexedDB-persisted query cache + a FIFO command outbox** (plus offline app-shell caching if scoped during grilling), retiring `apps/server/src/sync/` collection handlers and `apps/web/src/core/rxdb/`.

## Scope *(initial draft — confirm in Step 1 grilling)*

- Replace RxDB local-first reads (`useRxQuery`) with persisted query reads scoped by authenticated account (`accountKey`).
- Replace `item`/`listItem` RxDB push writes (`useRxMutation`, `useAddItem`) with optimistic UI updates backed by a persistent FIFO command outbox replaying against single-authority REST endpoints.
- Preserve real-time multi-user convergence via the existing SSE stream driving query invalidation rather than RxDB pull subjects.
- Preserve durable revocation on household removal / account switch / logout.
- Supersede `GROCERUN-65B, 70, 71, 72, 73, 48, 60` in `specs/BACKLOG.md` once complete.

## Out of scope *(initial draft — confirm in Step 1 grilling)*

- New product features (`GROCERUN-7`, `11/32/33`, `13`, `14`, `59`, etc.).
- Native mobile wrappers (Capacitor/Flutter).

## Affected areas (initial guess — verified in Step 2)

- `apps/web/src/core/` (`rxdb/`, `lib/`, `auth/`, `diagnostics/`)
- `apps/web/src/features/` (`lists/hooks/`, `stores/hooks/`, `households/hooks/`)
- `apps/web/src/routes/` & `components/` (`resetRxDb` call sites)
- `apps/server/src/sync/` (collection pull/push retirement; preserve/adapt SSE stream)
- `apps/server/src/` (idempotency handling + any missing read/list view endpoints)
- `apps/_shared/dtos/` & `apps/e2e/`
- `docs/` & `specs/BACKLOG.md` (Step 5 `docs-promote` after acceptance)

## Open questions (must be resolved via Step 1 `refine-spec` grilling)

1. Is `vite-plugin-pwa` (Workbox offline app-shell caching so cold reloads work offline in a grocery aisle) **in scope** for this pivot or a separate follow-up task?
2. Should offline mutations support **all** `Item`/`ListItem` edits (`toggle`, `quantity`, `add`, `remove`, `edit item`) — and should `startShopping`/`cancelShopping`/`completeList` stay **online-only** (draining pending item commands before `completeList`), or should any transition queue?
3. When an outbox command is permanently rejected by the server (`400 LIST_COMPLETED`, `403 MEMBERSHIP_REVOKED`, `404`), is **"drop command + toast explanation + snap UI to server state"** the desired UX, or do we also want an explicit "Pending / Failed Sync" indicator?
4. Should the existing baseline E2E issues (`smoke.spec.ts` `'Sign in with Google'` selector drift and `seedPlaywrightFixtures` `ECONNRESET` flakiness) be fixed as part of this task's E2E slice, or beforehand?
