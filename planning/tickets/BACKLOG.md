# Grocerun Backlog

> **Canonical source of truth:** Exported from Plane (`GROCERUN-1`..`GROCERUN-73`, 67 items) on **2026-08-20** and reconciled against repository state on **2026-11-23**. **In-repo markdown is now the single source of truth** (replacing Plane). `GROCERUN-N` IDs are preserved for traceability across commits, branches, and docs.
>
> **Reconciliation notes:**
> - `GROCERUN-62` was still `Todo` in the Plane export, but implementation, review, and E2E isolation tests landed on `main` (2026-08-20; archived at [`planning/archive/grocerun-62-account-scoped-rxdb.md`](../archive/grocerun-62-account-scoped-rxdb.md)). Listed in **Completed & Cancelled History**.
> - `GROCERUN-61` was `In Progress` in Plane; code and regression tests landed on `main` (per 2026-08-04 updates), awaiting only final closeout/verification if desired.
> - `GROCERUN-65` Stage A (contract) is Done; Stage B (`GROCERUN-65B`) is unblocked by `GROCERUN-62` and ready next.

---

## 1. Ready Next & In Progress

| ID | Title | Status | Priority | Spec / Notes |
|----|-------|--------|----------|--------------|
| **GROCERUN-65B** | Make household access revocation durable for offline clients (Stage B) | **Ready Next** | high | Stage A contract done in [`wiki/technical-design/rxdb-sync-protocol.md § Database Lifecycle`](../../wiki/technical-design/rxdb-sync-protocol.md#database-lifecycle). Unblocked by `GROCERUN-62`. Spec: [`grocerun-65b-durable-revocation-teardown.md`](grocerun-65b-durable-revocation-teardown.md). Deliverables: (1) `resetRxDb()` calls `teardownSyncInfrastructure()` → destroys DB → reinitialises → re-pulls all collections; (2) replace `removeHouseholdSubtreeFromLocalDb()` with full DB reset on household removal / leave / delete / `403` revocation; (3) ensure `cancelAllReplications()` calls `.cancel()` on each state before clearing. |
| **GROCERUN-61** | SSE sync regression tests (collection routing, skip self-notify, access memoization) | **Implemented / Closeout** | medium | Regression coverage for `fix/sse-transport-overfetch`. Per 2026-08-04 updates, all 10 ACs + 5 audit findings were implemented (including fixing duplicate `SseBroadcastService` DI provider between `SharedModule` and `SyncModule`, named `event: HEARTBEAT`, typed `SYNC_CHANGE` manifests, operation-local access cache, and passing `sse-broadcast.spec.ts` / `sse-notify.spec.ts` / `sync.service.spec.ts` / `sync-stream.test.ts`). Only needs final closeout/verification if desired. |

---

## 2. Todo (Refined & Ready)

| ID | Title | Estimate | Priority | Spec / Notes |
|----|-------|----------|----------|--------------|
| **GROCERUN-7** | Per-store and -section item ordering with auto-sort on add | L | none | Spec: [`item-ordering.md`](item-ordering.md). Sort key: `section.order ASC, item.order ASC NULLS LAST, item.name ASC`. Nullable `Item.order Int?`, shopping-mode-only DnD with in-memory diff sent via batch `PATCH items/reorder` on mode end, transactional bump+compact on server. |
| **GROCERUN-11** | Household activity feed (epic) | L | none | Shared household activity feed surfaced via notification bell. Parent of `GROCERUN-32` (`#11a`), `GROCERUN-33` (`#11b`), and `GROCERUN-34` (`#11c`). Boundary: ephemeral + self = toast; persistent + others = bell. |
| **GROCERUN-32** | `[#11a]` Notification data model + server API + sync | M | none | Child of `GROCERUN-11`. Spec: [`notification-data-model.md`](notification-data-model.md). Prisma `Notification` model, Zod DTOs, `UserNotificationService`, `NotificationsModule`, pull-only `notification` sync collection, RxDB schema, wiring in 6 mutation services. Blocks `GROCERUN-33`. |
| **GROCERUN-33** | `[#11b]` Notification bell UI + dual-dispatch hooks | M | none | Child of `GROCERUN-11`. Blocked by `GROCERUN-32`. Deliverables: `createNotification()`, `useNotifications`, `NotificationBell` (header/sidebar), `NotificationDropdown`, `NotificationItem`, `useHighlight`, and 4 dual-dispatch hooks (`useStartShopping`, `useCancelShopping`, `useJoinHousehold`, `useLeaveHousehold`). |
| **GROCERUN-23** | In-trip section reassignment | S | none | Reassign an item's section directly during an active shopping trip. |

---

## 3. Architecture Simplification Programme (Remaining)

Execution order, entry/exit gates, and collision rules are governed by [`architecture-simplification-implementation-path.md`](architecture-simplification-implementation-path.md).

### GROCERUN-71 — Consolidate server sync collection policy
- **State:** Backlog | **Priority:** high
- **Goal:** Make sync capabilities, access policy, and change fanout explicit without genericizing proven collection handlers.
- **Deliverables:**
  - Define a small typed collection-capability map for pull support, push support, changed-collection effects, and household resolution.
  - Reject pushes for server-authoritative collections instead of returning successful no-ops.
  - Consolidate sync access policy with shared authorization rules while preserving opaque sync denial semantics.
  - Make access memoization request-scoped rather than service-instance mutable state.
  - Centralize complete affected-collection manifests for REST and sync mutations.
  - Keep explicit `item` and `listItem` push handlers and direct Prisma access.
- **Dependencies:** Coordinate with `GROCERUN-63` (done); provides collection-effect policy to `GROCERUN-48` and `GROCERUN-72`.
- **Non-scope:** Do not recreate the reverted generic frontend replication factory or introduce repository layers.

### GROCERUN-70 — Retire duplicate REST shopping-item mutations
- **State:** Backlog | **Priority:** high
- **Goal:** Give shopping item writes one production authority: local RxDB followed by validated sync push.
- **Deliverables:**
  - Confirm no production caller uses REST add, toggle, quantity, or remove list-item routes.
  - Migrate integration fixtures, scripts, and E2E seeding away from those mutation endpoints.
  - Delete duplicate controller routes and service methods, plus duplicated restore, uniqueness, quantity, access, notification, and former lock behavior that exists only for REST item mutations.
  - Retain REST list lifecycle commands and catalog or configuration administration.
  - Add contract tests proving unsupported legacy routes are absent and sync remains the sole item-write path.
- **Dependencies:** Requires `GROCERUN-64` (done), `GROCERUN-63` (done), and `GROCERUN-71`.
- **Non-scope:** No removal of server-authoritative list lifecycle endpoints.

### GROCERUN-72 — Standardize REST-to-RxDB convergence
- **State:** Backlog | **Priority:** high
- **Goal:** Ensure server-authoritative mutations enter the local database through one predictable convergence path.
- **Deliverables:**
  - Use targeted replication pull as the canonical ingestion path for REST mutations.
  - Remove manual Prisma-response-to-RxDB mapping and direct list upsert after creation.
  - Remove the list-detail REST fallback so a screen cannot read from one authority and write through another.
  - Show a bounded syncing or not-found state until required local documents arrive.
  - Trigger and await only the collections affected by each REST command when navigation depends on them; consume centralized collection-effect manifests.
  - Add component and integration coverage for create, navigate, lifecycle transition, and delayed pull behavior.
- **Dependencies:** Requires `GROCERUN-63` (done) and `GROCERUN-71`. Required by `GROCERUN-73`.
- **Non-scope:** No removal of REST for configuration or lifecycle commands.

### GROCERUN-73 — Make trip completion replication-safe
- **State:** Backlog | **Priority:** high
- **Goal:** Prevent trip completion from archiving stale server state while local shopping edits are still pending.
- **Deliverables:**
  - **Client:** Flush debounced edits and wait for `item` and `listItem` replication to settle before completion; disable completion offline and provide bounded timeout, retry, and clear user feedback; avoid an unbounded `awaitInSync` hang.
  - **Server:** Conditionally transition only the intended lifecycle state to `COMPLETED`; read active list items inside the completion transaction; update purchase statistics from transaction-fresh rows; make repeated completion idempotent or return a deterministic conflict-safe result; broadcast and converge `list`, `listItem`, and `item` effects.
  - **Tests:** Cover pending local edits, timeout, offline completion, duplicate completion, concurrent completion, and catalog-stat correctness.
- **Dependencies:** Requires `GROCERUN-64` (done), `GROCERUN-68` (done), `GROCERUN-63` (done), `GROCERUN-70`, and `GROCERUN-72`. Final browser acceptance belongs in `GROCERUN-67`.

### GROCERUN-48 — Simplify SSE transport and real-time sync recovery
- **State:** Backlog | **Priority:** high
- **Goal:** Preserve immediate household updates while removing competing SSE watchdog, reconnect, and polling machinery.
- **Deliverables:**
  - Keep one foreground `EventSource` and close it while the tab is hidden.
  - Remove the custom watchdog and competing manual reconnect loop.
  - Prefer native `EventSource` reconnection, with pull-on-open and pull-on-visible recovery.
  - Avoid continuous 5-second all-collection fallback polling unless production evidence requires it.
  - Recreate the stream after auth token refresh so reconnect does not reuse an expired query token.
  - Notify other sessions of the pushing user and route only complete affected-collection manifests.
  - Replace selective local revocation cleanup with the durable reset behavior owned by `GROCERUN-65` and `GROCERUN-62`.
  - **2026-08-04 architecture-audit note:** The 20-second browser watchdog was not reset by a 15-second SSE comment heartbeat because `EventSource` comment lines do not dispatch a browser `message` event, forcing idle reconnects every 20s. Ensure liveness uses a dispatched heartbeat event (cf. `GROCERUN-61` `HEARTBEAT`) or is transport-aware, and include an idle-connection regression test.
- **Dependencies:** Requires `GROCERUN-69` (done), `GROCERUN-62` (done), `GROCERUN-65B`, `GROCERUN-63` (done), and `GROCERUN-71`. Acceptance coverage belongs in `GROCERUN-67`.
- **Non-scope:** No WebSocket migration, Redis pub/sub, or horizontal-deployment work.

### GROCERUN-67 — Add local-first and multi-user acceptance coverage
- **State:** Backlog | **Priority:** high
- **Goal:** Prove the simplified architecture's defining offline, account-isolation, and household-convergence guarantees.
- **Acceptance matrix:**
  - Two users edit one active list concurrently and converge.
  - One user operates multiple tabs without missing remote changes.
  - Offline `item` and `listItem` edits reconnect without duplicates or loss.
  - Completion handles pending edits, timeout, and offline state correctly.
  - Duplicate additions and future or backdated clocks converge safely.
  - Revocation while offline forces safe reset before further authenticated use.
  - Sequential accounts in one browser cannot see each other's cached records.
  - Missed SSE, `EventSource` reconnect, and visibility recovery converge.
  - Completed lists remain immutable.
- **Test allocation:** Server integration tests for protocol matrices + a small number of Playwright journeys for IndexedDB, offline transitions, two browser contexts, and final UI state.
- **Dependencies:** Acceptance gate for `GROCERUN-48`, `GROCERUN-62`, `GROCERUN-63`, `GROCERUN-64`, `GROCERUN-65`, `GROCERUN-68`, and `GROCERUN-70`–`73`.

### GROCERUN-66 — Reconcile architecture documentation with the implemented system
- **State:** Backlog | **Priority:** medium
- **Goal:** Finish the complexity-reduction programme with a trustworthy canonical description of the implemented system.
- **Deliverables:**
  - Supersede exclusive shopping-lock decisions and document collaborative status-only shopping.
  - Update ADR 007, sync protocol, SSE design, state machine, auth, account isolation (including orphaned IndexedDB cleanup note), revocation, and offline guarantees.
  - Correct client-timestamp, 5-second polling, unsupported-push, selective-cache-deletion, provider, database, and React Query claims.
  - Reconcile user-story status and `PROJECT-STATUS.md` with verified implementation and tests.
  - Clearly retain historical decisions as superseded rather than presenting them as current behavior.
- **Dependencies:** Execute after `GROCERUN-67` is green and implementation behavior is frozen.

---

## 4. Production Readiness & Operations Backlog

### GROCERUN-53 — Build durable local media storage foundation
- **State:** Backlog | **Priority:** medium | **Estimate:** L
- **Goal:** Provide the smallest durable local-media foundation needed before item photos: safely persist, read, and delete media beneath the existing mounted application data volume.
- **Deliverables:**
  - Define a minimal `StorageDriver` contract with `put`, `get`, and `delete`.
  - Implement `LocalFsStorageDriver` **only**, rooted at configured `/app/data/media` (or its configured equivalent).
  - Require `STORAGE_LOCAL_FS_PATH` when local storage is active; fail fast with an actionable configuration error.
  - Validate opaque storage keys strictly: no traversal, absolute paths, or arbitrary filesystem access.
  - Add unit/integration coverage for write/read/delete, invalid keys, missing/unwritable roots, and persistence after process/container restart.
  - Update deployment and backup/restore guidance so durable media and SQLite are treated as one recoverable data set.
- **Non-scope (strict):**
  - No runtime database switching: Prisma remains SQLite; `DB_DRIVER` is not an implemented Postgres capability.
  - No S3/MinIO stub, cloud driver, generic `url()` abstraction, or cross-driver migration orchestration.
  - No photo metadata, upload/read endpoints, RxDB schema changes, browser blob queue, or photo UI (those belong to `GROCERUN-14`).
- **Dependencies:** `GROCERUN-51` (done) supplies validated configuration. Prerequisite for the server-media portion of `GROCERUN-14` (and `GROCERUN-60`).

### GROCERUN-50 — Structured logging (`nest-pino`) + `CorrelationIdInterceptor`
- **State:** Backlog | **Priority:** high | **Estimate:** M
- **Goal:** Replace printf logging with structured JSON logs and per-request correlation IDs (`wiki/rules/production-quality.md §2`).
- **Deliverables:** Swap NestJS default `Logger` for `nest-pino` in `main.ts`; add `CorrelationIdInterceptor` (reads `X-Correlation-Id` or generates UUID, attaches to logs, echoes in response header); generate one correlation ID per page load in the web API client.
- **Non-scope:** Metrics and tracing come after structured/correlated logs.

### GROCERUN-52 — Split `/health` into `/health/live` and `/health/ready` probes
- **State:** Backlog | **Priority:** medium | **Estimate:** S
- **Goal:** Distinguish "process up" from "can serve requests" for orchestrators (Docker Compose, ECS, k8s).
- **Deliverables:** `/health/live` (always 200 once booted), `/health/ready` (runs `SELECT 1` via Prisma, fails if DB error or migrations unapplied), update `Dockerfile` `HEALTHCHECK` and compose files.

### GROCERUN-55 — Graceful shutdown + OIDC metadata fetch timeout
- **State:** Backlog | **Priority:** medium | **Estimate:** S
- **Goal:** Prevent deploys/restarts from dropping in-flight requests and prevent hung IdPs from hanging startup (`wiki/rules/production-quality.md §3.2`).
- **Deliverables:** Call `app.enableShutdownHooks()` in `main.ts` and handle `SIGTERM` drain; add `AbortSignal.timeout(5_000)` to OIDC metadata fetch in `bootstrapAuth`.

### GROCERUN-56 — CI-enforce top 5 standards + write ops runbook
- **State:** Backlog | **Priority:** low | **Estimate:** L
- **Goal:** Turn documented standards into automated CI guardrails and provide an operational runbook.
- **Deliverables:** CI checks for missing `deleted` filter in Prisma `findMany`/`findFirst` on soft-delete models, pagination DTO on `@Get()` collection endpoints, no explicit `any` in web app (related: `GROCERUN-43`), plus remaining top-5 checks; write `wiki/development/runbook.md` (deploy, rollback, restore backup, rotate secret, debug stuck sync, safe restart).

### GROCERUN-57 — Postgres backup story — design before `DB_DRIVER=postgres` flip
- **State:** Backlog | **Priority:** medium
- **Goal:** Design the Postgres backup story before flipping `DB_DRIVER=postgres` in production.
- **Deliverables:** Document why SQLite file-copy backup is invalid for Postgres; design `pg_dump` cron/sidecar for self-host and RDS automated backups for AWS; define restore-drill procedure and configurable retention window. Related: `GROCERUN-53`.

### GROCERUN-60 — Tombstone cleanup job — permanent delete of stale soft-deleted records + photo file cleanup
- **State:** Backlog | **Priority:** low
- **Goal:** Periodic tombstone cleanup job permanently deleting records where `deleted = true AND deletedAt < now() - TOMBSTONE_WINDOW_MS` (15 days per `GROCERUN-68`) across `stores`, `sections`, `items`, `lists`, `listItems`, and `households`, plus `StorageDriver.delete()` cleanup for hard-deleted/replaced/orphaned `photoUrl` files + cleanup observability (run logs, deleted counts, storage failure tracking).
- **Dependencies:** `GROCERUN-53` (`StorageDriver`), `GROCERUN-51` (done — validated config); related `GROCERUN-14` (photo field).

### GROCERUN-40 — Analyze and reduce Vite production bundle chunks
- **State:** Backlog | **Priority:** medium | **Estimate:** M | **Parent:** `GROCERUN-31`
- **Goal:** Understand and reduce Vite >500 kB chunk warnings (`main` ~1,060 kB, `webcrypto-liner-shim` ~487 kB) without destabilizing local-first startup or auth bootstrap.
- **Deliverables:** Add bundle analysis, decide on dynamic imports / Rollup `manualChunks` / documented threshold, verify auth + sync reliability, record before/after sizes.

### GROCERUN-42 — Investigate Prisma and NestJS transitive audit findings
- **State:** Backlog | **Priority:** medium | **Estimate:** S | **Parent:** `GROCERUN-31`
- **Goal:** Separate real production risk from `npm audit` noise (`@hono/node-server` via Prisma dev tooling, `multer` via `@nestjs/platform-express`) without blind major-version downgrades.

### GROCERUN-43 — Clean up web `no-explicit-any` lint warnings
- **State:** Backlog | **Priority:** medium | **Estimate:** S | **Parent:** `GROCERUN-31`
- **Goal:** Eliminate the 25 `@typescript-eslint/no-explicit-any` warnings in `apps/web` (concentrated in `button.tsx`, `sortable.tsx`, `core/rxdb/database.ts`, `useCompleteAndCreateList.test.ts`, `use-screen-wake-lock.ts`, `vitest.config.ts`) and evaluate promoting the rule to `error`.

### GROCERUN-47 — Ops dashboard: SSE connection metrics and admin awareness
- **State:** Backlog | **Priority:** none
- **Goal:** Provide ops visibility into SSE connection health, sync throughput, and active users (active SSE connections per user, total open connections, notification delivery success/failure counts, sync pull/push latency histograms, enriched health check, optional Prometheus endpoint).

---

## 5. Product & UX Backlog

### Refined / Detailed Backlog Items

| ID | Title | Estimate | Priority | Spec / Notes |
|----|-------|----------|----------|--------------|
| **GROCERUN-14** | Photo field on shopping list items | M | none | Spec: [`GROCERUN-14-photo-field-on-items.md`](GROCERUN-14-photo-field-on-items.md). Optional `photoUrl` on `Item`, offline-first client capture/compression + Dexie blob store, `POST /api/v1/media/items/:itemId` + `GET /api/v1/media/items/:key.jpg` over `StorageDriver`. Gated on `GROCERUN-53`, `GROCERUN-71`, and `GROCERUN-65B`. |
| **GROCERUN-59** | Zero-auth list sharing with scoped access token | — | medium | Goal: share a single list with a non-member via a zero-auth link (`ListShareToken` model with `ACTIVE`/`REVOKED`/`EXPIRED`, `TokenGuard`, public endpoints `/api/v1/public/lists/:token/*` + owner endpoints `/api/v1/lists/:id/share-tokens*`, `/share/:token` `SharedListPage` using plain REST + SSE without RxDB; prereq: split `ListEditor` into planning and shopping views). **Note:** originally drafted before `GROCERUN-64`, so lock-acquisition/reclaim-lock parts must be redesigned for collaborative shopping before implementation. |
| **GROCERUN-3** | Sync status UX: offline/online visual feedback + stale data indicators | M | none | Two-layer UX: ambient connectivity dot / last-synced timestamp in nav bar + sync event notifications through the bell (`GROCERUN-11`). Depends on `GROCERUN-11` and RxDB replication state hooks. |
| **GROCERUN-4** | Guided setup wizard for new users | L | none | Reduce empty-state drop-off (household → first store → first list). Decision pending between standalone modal wizard (unblocked) and durable guided tour via `GROCERUN-11` bell notifications (recommended once `#11` ships). |
| **GROCERUN-12** | Push notifications for household events | XL | none | PWA service worker push + backend FCM/APNs + user notification preferences. Depends on household features and `GROCERUN-11` maturing first. |
| **GROCERUN-34** | `[#11c]` Sync conflict notifications + lock toast cleanup | XS | none | Child of `GROCERUN-11`. Lock-toast cleanup superseded by `GROCERUN-64`; remaining scope is sync conflict notifications only (do not implement until `GROCERUN-11` notification design is settled). |
| **GROCERUN-45** | Transfer household ownership (offer/accept flow) | — | none | Allow owners to offer ownership transfer to another member and leave once accepted (unblocks remaining owner-with-members case from `GROCERUN-8`). Blocked on `GROCERUN-11`. |
| **GROCERUN-46** | Display name picker on first login | — | none | Post-login gate when `user.name` is null/empty (`PATCH /users/me`), removing reliance on OIDC `name` claim for generic IdPs. Related to `GROCERUN-4`. |

### Unrefined Catalog, Shopping & History Ideas

| ID | Title | Epic / Labels | Estimate |
|----|-------|---------------|----------|
| **GROCERUN-13** | Per-household item catalog for multi-store shopping | `epic-catalog`, `ux` | XL |
| **GROCERUN-15** | Barcode scanning to add items | `epic-catalog`, `ux` | L |
| **GROCERUN-16** | Recurring items / staples list | `epic-catalog`, `ux` | S |
| **GROCERUN-17** | Pantry check: pre-trip review of staples | `epic-catalog`, `ux` | M |
| **GROCERUN-18** | Fuzzy matching for item search (typo-tolerant) | `epic-catalog`, `ux` | S |
| **GROCERUN-19** | Filter modes for list creation (by frequency / favorites) | `epic-catalog`, `ux` | M |
| **GROCERUN-21** | Quick-add from trip history ("buy again") | `epic-shopping`, `ux` | S |
| **GROCERUN-22** | Bulk actions on shopping list items | `epic-shopping`, `ux` | M |
| **GROCERUN-24** | Horizon: receipt photo → OCR → item matching + price tracking | `epic-history`, `ux` | XL |
| **GROCERUN-25** | Manual price entry on list items during shopping | `epic-history`, `ux` | S |
| **GROCERUN-26** | Trip detail / history view | `epic-history`, `ux` | M |
| **GROCERUN-27** | Trip completion: prompt to add items bought off-list | `epic-history`, `ux` | S |
| **GROCERUN-28** | Calendar view of shopping history | `epic-history`, `ux` | S |
| **GROCERUN-29** | Media capture capability (PWA camera + photo picker) | `epic-history`, `ux` | L |

---

## 6. Completed & Cancelled History

### Done (18 items)

| ID | Title | Completed / Reconciled | Outcome Summary |
|----|-------|------------------------|-----------------|
| **GROCERUN-1** | Show "clean local db and resync" button in error boxes | 2026-06-16 | Error boundary / error boxes expose local DB reset & resync action from settings. |
| **GROCERUN-2** | Confirm dialog for destructive store/household deletion | 2026-06-16 | Shared AlertDialog confirmation warns about cascading effects before deleting stores or households. |
| **GROCERUN-5** | Stores page: card tap → store details, not "navigate to list" | 2026-06-16 | Store card primary tap navigates to store details/configuration. |
| **GROCERUN-6** | Consolidate store detail + configuration into one page | 2026-06-17 | Merged store detail and settings into `/stores/:id` with inline editing, Lists/Sections/Stats tabs, and danger zone. |
| **GROCERUN-8** | Allow leaving own household | 2026-06-17 | Added `useHouseholdPermissions()` and leave-household flow (with owner-only/transfer-first guard). |
| **GROCERUN-9** | Household member management: list and remove members | 2026-06-22 | Owners can view member list with role badges and remove members. |
| **GROCERUN-20** | Prompt to create new list from unchecked items on shopping mode completion | 2026-06-17 | Extended `TripSummary` + `useCompleteAndCreateList` + `networkAwareErrorToast` to roll leftover items into a new list. |
| **GROCERUN-31** | Audit and fix build warnings, deprecated packages, and npm vulnerabilities | 2026-06-22 | Upgraded server ESLint 9 + Supertest 7, hardened Docker non-root user, fixed TanStack Router test-file warning & Turbo outputs. |
| **GROCERUN-39** | Make OIDC provider configurable — generic IdP support for self-hosting | 2026-06-23 | Removed Google hardcodes, kept Google-specific PKCE exceptions conditional, verified generic OIDC (Authentik) alongside Google. |
| **GROCERUN-41** | Evaluate RxDB 17 upgrade for ajv/ws audit findings | 2026-06-22 | Evaluated RxDB 17 migration path and audit findings (`ajv`/`ws`) for core persistence layer. |
| **GROCERUN-44** | Free-text comment field on shopping list items | 2026-06-18 | Added optional `note` column on `Item` across Prisma, sync, RxDB, edit dialog, and list row popover. |
| **GROCERUN-49** | Verify OIDC client-secret flow before AWS exposure | 2026-06-23 | Audited `docker-entrypoint.sh` and confirmed/secured PKCE token flow so no OIDC client secret leaks to the browser. |
| **GROCERUN-51** | Validated Config Module replacing scattered `process.env` reads | 2026-08-04 | Replaced scattered `process.env` reads with a Zod-validated config module failing fast at boot. |
| **GROCERUN-62** | Isolate RxDB data by authenticated account | 2026-08-20 *(reconciled)* | Implemented `grocerun-{accountKey}-v9` DB naming, teardown-on-switch in `getRxDb()`/`resetRxDb()`, unit tests, and E2E `account-switch.spec.ts` ([archived plan](../archive/grocerun-62-account-scoped-rxdb.md)). |
| **GROCERUN-63** | Validate sync inputs and remove client-clock authority | 2026-08-13 | Added Zod validation on pull/push, server-authoritative timestamps/checkpoints, canonical-parent checks, and typed conflict reasons (`LIST_COMPLETED`, `MEMBERSHIP_REVOKED`, `CONCURRENT_EDIT`). |
| **GROCERUN-64** | Replace exclusive shopping lock with collaborative shopping | 2026-08-04 | Dropped `assignedTo` and `shopping-lock.ts`, enabled multi-member collaborative edits on `PLANNING`/`SHOPPING` lists, migrated RxDB `listSchema` v0→v1, and updated docs/E2E. |
| **GROCERUN-68** | Define maximum offline window and forced sync rebase | 2026-08-05 | Codified 6 offline/rebase policies in ADR 007 Refinements (including 15-day tombstone window and stale-checkpoint forced re-pull). |
| **GROCERUN-69** | Consolidate application auth and session consumption | 2026-08-12 | Made `apps/web/src/core/auth/session.ts` the single auth/session facade (`getAccountKey()`, `onSessionChange`, `getStreamUrl`, deduped token/refresh logic) and wired logout/invalidation teardown. |

### Cancelled (2 items)

| ID | Title | Updated | Reason |
|----|-------|---------|--------|
| **GROCERUN-10** | Non-shopping members adding items to active shopping list | 2026-08-04 | Subsumed by `GROCERUN-64` (collaborative shopping allows any household member to edit active lists). |
| **GROCERUN-30** | Integrate e2e tests into CI/CD pipeline | 2026-08-04 | Premise already delivered locally (`npm run e2e:run` runs 7 Playwright journeys) while PR/main CI runs lint + unit/integration; reopen separately if always-on CI e2e is needed later. |
