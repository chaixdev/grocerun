# GROCERUN-32: Notification Data Model, REST API, and Sync

> **Status:** Draft (ungrilled — run `.opencode/skills/refine-spec/SKILL.md` before planning)  
> **Source:** [`specs/BACKLOG.md`](../BACKLOG.md) (`GROCERUN-32`, child of `GROCERUN-11`)

## Context

Household members currently have no persisted activity feed showing events performed by other members (new store, completed trip, member joined). Existing SSE infrastructure (`SseSyncBroadcastService`) only signals RxDB collection resyncs.

## Scope

- Persist user-scoped household notifications on the server, expose paginated read and mark-read REST endpoints, and add a pull-only `notification` sync collection to RxDB + server sync.
- Emit notifications from core household/store/section/list/invitation mutations to household members other than the actor and notify affected clients via scoped SSE (`['notification']`).

## Out of scope

- Frontend notification bell UI, dropdown, and dual-dispatch hooks (`GROCERUN-33`).
- Web Push / service worker push notifications (`GROCERUN-12`), per-type preferences, and sync conflict toasts (`GROCERUN-34`).

## Affected areas (initial guess — verified in Step 2)

- `apps/_shared/dtos/`
- `apps/server/` (Prisma `Notification` model, notifications module, shared notification helper, sync pull collection, mutation service triggers)
- `apps/web/src/core/rxdb/` (notification schema & pull-only replication)

## Acceptance criteria

- **AC-001**: Given a household member adds a store, adds a section, creates/completes a list, or accepts an invitation, when the mutation succeeds, then persistent notification records are created for other household members (excluding the actor) and a scoped `['notification']` SSE resync is dispatched.
- **AC-002**: Given an authenticated user queries `GET /notifications` or marks items read (`PATCH /notifications/:id/read`, `PATCH /notifications/read-all`), when called, then only notifications accessible to that user are returned/updated with pagination.
- **AC-003**: Given a client pulls `/sync/notification/pull`, when synced, then notifications paginate deterministically via `(updatedAt, id)` checkpoints and populate the local read-only RxDB `notifications` collection.

## Edge cases

- **EC-001**: Notification creation and SSE broadcast failures must never fail the primary domain mutation.
- **EC-002**: Leaving or being removed from a household must stop future notifications and clear revoked local notification data cleanly.

## Open questions

- Confirm whether `GROCERUN-71` (sync capability map) and `GROCERUN-65B` (durable revocation teardown) should land before `GROCERUN-32` during Step 1 grilling (`refine-spec`).
