# Grocerun Backlog

> **Single source of truth for unstarted work:** Exported from Plane (`GROCERUN-1`..`GROCERUN-73`) and consolidated under Grocerun's SDDLC [`specs/`](./README.md) model. `GROCERUN-N` IDs are preserved for commit and ADR traceability.
>
> **How to start an item:** Create or open its `specs/<YYYYMMDD>-<slug>/` folder and run Step 1 (`refine-spec` + `grilling`) before planning (`refine-plan`).

---

## 1. Ready Next & Closeout

| ID | Title | Status | Priority | Spec / Notes |
|---|---|---|---|---|
| **GROCERUN-65B** | Make household access revocation durable for offline clients (Stage B) | **Ready Next** | high | Stage A contract documented in [`docs/technical-design/rxdb-sync-protocol.md`](../docs/technical-design/rxdb-sync-protocol.md). Unblocked by `GROCERUN-62`. Draft spec: [`specs/20261123-grocerun-65b-durable-revocation-teardown/spec.md`](./20261123-grocerun-65b-durable-revocation-teardown/spec.md) *(ungrilled)*. |
| **GROCERUN-61** | SSE sync regression tests (collection routing, skip self-notify, access memoization) | **Implemented / Closeout** | medium | Code and regression specs landed (`sse-broadcast.spec.ts`, `sse-notify.spec.ts`, `sync.service.spec.ts`, `sync-stream.test.ts`); awaiting only final closeout/verification if desired. |

---

## 2. Todo (Refined / Detailed Candidates)

| ID | Title | Estimate | Priority | Spec / Notes |
|---|---|---|---|---|
| **GROCERUN-7** | Per-store and -section item ordering with auto-sort on add | L | none | Sort key: `section.order ASC, item.order ASC NULLS LAST, item.name ASC`. Nullable `Item.order Int?`, shopping-mode-only DnD with in-memory diff sent via batch `PATCH items/reorder` on mode end, transactional bump+compact on server. |
| **GROCERUN-11** | Household activity feed (epic) | L | none | Shared household activity feed surfaced via notification bell. Parent of `GROCERUN-32`, `GROCERUN-33`, and `GROCERUN-34`. Boundary: ephemeral + self = toast; persistent + others = bell. |
| **GROCERUN-32** | `[#11a]` Notification data model + server API + sync | M | none | Child of `GROCERUN-11`. Draft spec: [`specs/20261123-grocerun-32-notification-data-model/spec.md`](./20261123-grocerun-32-notification-data-model/spec.md) *(ungrilled)*. Blocks `GROCERUN-33`. |
| **GROCERUN-33** | `[#11b]` Notification bell UI + dual-dispatch hooks | M | none | Child of `GROCERUN-11`. Blocked by `GROCERUN-32`. Deliverables: `createNotification()`, `useNotifications`, `NotificationBell`, `NotificationDropdown`, `NotificationItem`, `useHighlight`, and dual-dispatch hooks. |
| **GROCERUN-23** | In-trip section reassignment | S | none | Reassign an item's section directly during an active shopping trip. |

---

## 3. Architecture Simplification Programme (Remaining Sequence)

**Recommended execution order:**
1. **`GROCERUN-65B`** (Ready Next — prerequisite for `GROCERUN-48` and `GROCERUN-14`)
2. **`GROCERUN-71`** (Server sync collection policy consolidation — prerequisite for `GROCERUN-70`, `GROCERUN-72`, `GROCERUN-48`)
3. **`GROCERUN-70`** (Retire duplicate REST item mutations) & **`GROCERUN-72`** (Standardize REST-to-RxDB pull convergence)
4. **`GROCERUN-73`** (Replication-safe trip completion — depends on `GROCERUN-70`, `GROCERUN-72`)
5. **`GROCERUN-48`** (Simplify SSE transport & foreground-only `EventSource` — depends on `GROCERUN-65B`, `GROCERUN-71`)
6. **`GROCERUN-67`** (Local-first & multi-user Playwright acceptance matrix — final gate for programme)

*(`GROCERUN-66` was subsumed by the SDDLC `docs/` + `specs/` cutover in `20261123-adopt-sddlc-workflow`, leaving only post-`GROCERUN-67` incremental promotions via Step 5 `docs-promote`.)*

### GROCERUN-71 — Consolidate server sync collection policy
- **State:** Backlog | **Priority:** high
- **Goal:** Make sync capabilities, access policy, and change fanout explicit without recreating the reverted frontend replication factory.
- **Deliverables:** Typed collection-capability map (pull/push/affected-collections/household resolution); reject pushes on server-authoritative collections instead of returning `[]`; request-scoped access memoization; centralized affected-collection manifests.

### GROCERUN-70 — Retire duplicate REST shopping-item mutations
- **State:** Backlog | **Priority:** high
- **Goal:** Give shopping item writes one production authority: local RxDB followed by validated sync push.
- **Dependencies:** `GROCERUN-71`.

### GROCERUN-72 — Standardize REST-to-RxDB convergence
- **State:** Backlog | **Priority:** high
- **Goal:** Route server-authoritative REST mutations into RxDB exclusively via targeted replication pull (remove manual Prisma-to-RxDB mapping and list-detail REST fallback).
- **Dependencies:** `GROCERUN-71`. Required by `GROCERUN-73`.

### GROCERUN-73 — Make trip completion replication-safe
- **State:** Backlog | **Priority:** high
- **Goal:** Flush debounced edits and wait with bounded timeout for `item`/`listItem` replication before completion; keep completion transactional and idempotent on the server.
- **Dependencies:** `GROCERUN-70`, `GROCERUN-72`.

### GROCERUN-48 — Simplify SSE transport and real-time sync recovery
- **State:** Backlog | **Priority:** high
- **Goal:** Foreground-only `EventSource` (close while tab hidden), remove competing 20s watchdog/5s continuous fallback polling, recreate stream on token refresh, use dispatched `HEARTBEAT` events, and emit complete affected-collection manifests.
- **Dependencies:** `GROCERUN-65B`, `GROCERUN-71`.

### GROCERUN-67 — Local-first and multi-user acceptance coverage
- **State:** Backlog | **Priority:** high
- **Goal:** Prove multi-user convergence, multi-tab sync, offline reconnect, completion under pending edits, revocation reset, account switching isolation, and `COMPLETED` immutability across server integration + critical Playwright journeys.
- **Dependencies:** Acceptance gate for `GROCERUN-65B`, `GROCERUN-70`–`73`, `GROCERUN-48`.

---

## 4. Production Readiness & Operations Backlog

- **GROCERUN-53** *(Backlog, medium, L)* — Durable local media storage foundation (`StorageDriver` + `LocalFsStorageDriver` under `/app/data/media`, `STORAGE_LOCAL_FS_PATH` validation, backup integration). Prerequisite for `GROCERUN-14` & `GROCERUN-60`.
- **GROCERUN-50** *(Backlog, high, M)* — Structured JSON logging (`nest-pino`) + `CorrelationIdInterceptor`.
- **GROCERUN-52** *(Backlog, medium, S)* — Split `/health` into `/health/live` and `/health/ready` (`SELECT 1` DB check).
- **GROCERUN-55** *(Backlog, medium, S)* — `app.enableShutdownHooks()` + `AbortSignal.timeout(5_000)` on OIDC metadata fetch.
- **GROCERUN-56** *(Backlog, low, L)* — CI enforcement for `deleted: false`, paginated `@Get()` DTOs, web `no-explicit-any`, and ops runbook.
- **GROCERUN-57** *(Backlog, medium)* — Design Postgres backup/restore procedure (`pg_dump` / RDS) before ever enabling Postgres.
- **GROCERUN-60** *(Backlog, low)* — Periodic tombstone cleanup job (`deleted = true` older than 15d window) + orphaned `photoUrl` storage cleanup. Depends on `GROCERUN-53`.
- **GROCERUN-40** *(Backlog, medium, M)* — Analyze and split Vite >500 kB production bundle chunks.
- **GROCERUN-42** *(Backlog, medium, S)* — Audit Prisma/NestJS transitive `npm audit` findings.
- **GROCERUN-43** *(Backlog, medium, S)* — Eliminate 25 web `no-explicit-any` warnings and promote rule to `error`.
- **GROCERUN-47** *(Backlog)* — Ops metrics/health visibility for active SSE connections and sync latency.
- **GROCERUN-FORGEJO** *(Backlog)* — Migrate git hosting, GHA workflows, and OCI image registry from GitHub/`ghcr.io` to self-hosted Forgejo + Forgejo Actions.

---

## 5. Product & UX Backlog

### Detailed Backlog Items

| ID | Title | Estimate | Priority | Notes |
|---|---|---|---|---|
| **GROCERUN-14** | Photo field on shopping list items | M | none | Optional `photoUrl` on `Item`, offline capture/compression + Dexie blob store, `POST /api/v1/media/items/:itemId` + `GET /api/v1/media/items/:key.jpg` over `StorageDriver`. Gated on `GROCERUN-53`, `GROCERUN-71`, `GROCERUN-65B`. |
| **GROCERUN-59** | Zero-auth list sharing with scoped access token | — | medium | `ListShareToken` (`ACTIVE`/`REVOKED`/`EXPIRED`), `TokenGuard`, public `/api/v1/public/lists/:token/*` + `/share/:token`. Must be redesigned for collaborative shopping (`GROCERUN-64`). |
| **GROCERUN-3** | Sync status UX (connectivity dot + stale indicator) | M | none | Two-layer UX: ambient connectivity dot + sync notifications via `GROCERUN-11`. |
| **GROCERUN-4** | Guided setup wizard for new users | L | none | Household → first store → first list onboarding flow. |
| **GROCERUN-12** | Push notifications for household events | XL | none | PWA service worker push + FCM/APNs + user preferences. |
| **GROCERUN-34** | `[#11c]` Sync conflict notifications | XS | none | Child of `GROCERUN-11`; scope reduced to sync conflict notifications after `GROCERUN-64`. |
| **GROCERUN-45** | Transfer household ownership (offer/accept) | — | none | Unblocks owner-with-members departure (`GROCERUN-8`). Blocked on `GROCERUN-11`. |
| **GROCERUN-46** | Display name picker on first login | — | none | Post-login `PATCH /users/me` gate when `user.name` is empty on generic OIDC providers. |

### Unrefined Catalog, Shopping & History Ideas

- **GROCERUN-13** *(XL)* — Per-household shared item catalog for multi-store shopping
- **GROCERUN-15** *(L)* — Barcode scanning to add items
- **GROCERUN-16** *(S)* — Recurring items / staples list
- **GROCERUN-17** *(M)* — Pre-trip pantry check of staples
- **GROCERUN-18** *(S)* — Client-side fuzzy matching for item search
- **GROCERUN-19** *(M)* — Filter modes for list creation (frequency / favorites)
- **GROCERUN-21** *(S)* — Quick-add from trip history ("buy again")
- **GROCERUN-22** *(M)* — Bulk actions on shopping list items
- **GROCERUN-24** *(XL)* — Receipt photo OCR + price tracking
- **GROCERUN-25** *(S)* — Manual price entry during shopping
- **GROCERUN-26** *(M)* — Dedicated trip detail / history view
- **GROCERUN-27** *(S)* — Prompt to add off-list items on trip completion
- **GROCERUN-28** *(S)* — Calendar view of shopping history
- **GROCERUN-29** *(L)* — Reusable PWA camera + photo picker capability

---

## 6. Completed & Cancelled History

### Done (19 items)

| ID | Title | Completed | Outcome Summary |
|---|---|---|---|
| **GROCERUN-1** | Show "clean local db and resync" button in error boxes | 2026-06-16 | Error boundary / error boxes expose local DB reset & resync action. |
| **GROCERUN-2** | Confirm dialog for destructive store/household deletion | 2026-06-16 | Shared AlertDialog confirmation before cascading deletes. |
| **GROCERUN-5** | Stores page: card tap → store details | 2026-06-16 | Store card primary tap opens store configuration. |
| **GROCERUN-6** | Consolidate store detail + configuration into one page | 2026-06-17 | Merged into `/stores/:id` with Lists/Sections/Stats tabs and danger zone. |
| **GROCERUN-8** | Allow leaving own household | 2026-06-17 | Added `useHouseholdPermissions()` and leave-household flow. |
| **GROCERUN-9** | Household member management: list and remove members | 2026-06-22 | Owners can inspect members and remove non-owners. |
| **GROCERUN-20** | Roll unchecked items into new list on completion | 2026-06-17 | Extended `TripSummary` + `useCompleteAndCreateList` + `networkAwareErrorToast`. |
| **GROCERUN-31** | Audit and fix build warnings and Docker hardening | 2026-06-22 | Upgraded server ESLint 9 + Supertest 7, hardened Docker non-root user. |
| **GROCERUN-39** | Configurable generic OIDC provider support | 2026-06-23 | Removed Google hardcodes; verified Authentik alongside Google. |
| **GROCERUN-41** | Evaluate RxDB 17 upgrade (`ajv`/`ws`) | 2026-06-22 | Evaluated RxDB 17 upgrade path and audit impact. |
| **GROCERUN-44** | Free-text note field on items | 2026-06-18 | Added optional `Item.note` across Prisma, sync, RxDB, and UI. |
| **GROCERUN-49** | Audit OIDC client-secret flow | 2026-06-23 | Confirmed PKCE without leaking secrets for standard OIDC providers. |
| **GROCERUN-51** | Validated Config Module (`GRO-ADR-010`) | 2026-08-04 | Replaced scattered `process.env` reads with Zod-validated `env` singleton. |
| **GROCERUN-62** | Isolate RxDB data by authenticated account | 2026-08-20 | Account-scoped `grocerun-{accountKey}-v9` DBs + teardown on switch (`5098d78`). |
| **GROCERUN-63** | Validate sync inputs and remove client-clock authority | 2026-08-13 | Zod pull/push validation, server timestamps, canonical parent checks, typed conflicts. |
| **GROCERUN-64** | Collaborative shopping (remove exclusive lock) | 2026-08-04 | Dropped `assignedTo` and `shopping-lock.ts`; enabled multi-member collaborative edits. |
| **GROCERUN-66** | Reconcile docs with implemented system | 2026-11-23 | Completed via doc scrub (`0386f52`) and SDDLC `docs/` cutover (`20261123-adopt-sddlc-workflow`). |
| **GROCERUN-68** | Define max offline window and forced rebase | 2026-08-05 | 15-day tombstone window and stale-checkpoint rebase codified in `GRO-ADR-007`. |
| **GROCERUN-69** | Consolidate application auth facade | 2026-08-12 | Centralized `@/core/auth` (`session.ts`, `useAuth`, `requireAuth`) and invalidation teardown. |

### Cancelled (2 items)

| ID | Title | Updated | Reason |
|---|---|---|---|
| **GROCERUN-10** | Non-shopping members adding items to active list | 2026-08-04 | Subsumed by `GROCERUN-64`. |
| **GROCERUN-30** | Integrate e2e tests into CI/CD pipeline | 2026-08-04 | Kept local-only (`npm run e2e:run -w e2e`) while CI runs lint + unit/integration. |
