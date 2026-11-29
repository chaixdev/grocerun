# Code Review — TanStack Query, FIFO Outbox & PWA Offline Pivot

- **Task:** `specs/20261123-tanstack-query-outbox-pivot/`
- **Git Range:** `8c7bcd0..91568ff` (Slices 1–6)
- **Status:** ALL DISPOSITIONED
- **Verdict:** Accepted — all 11 findings fixed and verified (`365` Vitest + `21/21` Playwright E2E)

---

## Triage Manifest

| ID | Severity | Scope | Summary | Status |
|---|---|---|---|---|
| **H-1** | HIGH | `code` | Store catalog never prefetched on list/store load; `applyCatalogOverlay` & `applyOutboxOverlay` not wired into `useAddItem` | FIXED |
| **H-2** | HIGH | `code` | `householdId` never populated on production outbox commands; `purgeHouseholdFromOutbox` is a no-op and revocation doesn't scrub remaining queued commands/queries | FIXED |
| **M-1** | MEDIUM | `code` | `IdempotencyService` omits 7-day lazy prune (`ProcessedCommand` grows unbounded) | FIXED |
| **M-2** | MEDIUM | `code` | `ListsService.getLists` and `HouseholdOverviewService` count soft-deleted `ListItem` rows in `_count.items` (`DATA-01`) | FIXED |
| **M-3** | MEDIUM | `code` | `IdempotencyService` catches any `P2002` (not just `ProcessedCommand` PK) and `addItemToList` can 500 on cross-store/cross-list client ID collision | FIXED |
| **M-4** | MEDIUM | `code` | `clearAllLocalData` / `OutboxStore.clear()` does not notify active subscribers, leaving `"N changes pending"` pill stuck after `"Clear local cache & resync"` | FIXED |
| **M-5** | MEDIUM | `code` | `LiveRoot` unmounts `OfflineAuthenticatedShell` immediately on `window` `online`, racing with `OutboxProvider` flush and uninitialized OIDC | FIXED |
| **M-6** | MEDIUM | `code` | Multi-tab `localStorage` fallback lock does not renew its 30s lease during long flushes | FIXED |
| **L-1** | LOW | `code` | Uncalled duplicate Slice 1 routes & unused `RemoveItemSchema`/`ListIdSchema`; `household-view.spec.ts` & `idempotency.spec.ts` should cover live routes | FIXED |
| **L-2** | LOW | `code` | New Playwright specs mix role/text selectors with `data-testid`; `apps/e2e/README.md` test count says `19` instead of `21` | FIXED |
| **L-3** | LOW | `code` | Stale pre-pivot RxDB comments remain in 5 web files (`STR-09`) | FIXED |

---

## Findings

### [H-1] Store catalog is never prefetched on list/store load; `applyCatalogOverlay` & `applyOutboxOverlay` not wired into `useAddItem`
- **Severity:** HIGH | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/web/src/features/lists/hooks/useListQueries.ts:66-79`, `apps/web/src/features/lists/hooks/useAddItem.ts:70-89`, `apps/web/src/features/lists/hooks/data-access.ts:24-32`
- **Problem:** Opening a list or store online never prefetches `queryKeys.items(storeId)` (`getStoreCatalog` only runs when typing into `ItemAutocomplete`), so going offline breaks autocomplete (`"No matches"`) and falsely triggers `NEEDS_SECTION` for existing catalog items. Additionally, `useAddItem` reads raw `queryClient.getQueryData` without `applyOutboxOverlay` or `applyCatalogOverlay` (which has zero production callers), allowing duplicate offline adds to bypass `ALREADY_EXISTS`.
- **Fix:** Prefetch/subscribe to `queryKeys.items(storeId)` inside `useListDetail` (once `store.id` is known) and `useStore(storeId)`; wire `applyCatalogOverlay` into catalog reads (`data-access.ts` / `useAddItem.ts`) and `applyOutboxOverlay` into `useAddItem`'s `ALREADY_EXISTS` check.
- **Test:** In `apps/web/src/features/lists/hooks/__tests__/offline-hooks.test.tsx`, verify `useListDetail` prefetches store catalog, offline `useAddItem` matches cached/overlaid catalog items without `NEEDS_SECTION`, and duplicate offline adds return `ALREADY_EXISTS`.

### [H-2] `householdId` is never populated on production outbox commands; revocation fails to purge remaining commands & cached household queries
- **Severity:** HIGH | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/web/src/features/lists/hooks/{useAddItem,useLists,useItems}.ts`, `apps/web/src/core/outbox/outbox-engine.ts:326-330,403-405`, `apps/web/src/core/query/query-keys.ts:95-102`
- **Problem:** None of the 5 production `enqueue(...)` call sites pass `householdId` (`ListDetail['store']` doesn't type `householdId`), so `purgeHouseholdFromOutbox(householdId)` always removes `0` commands. On `403 HOUSEHOLD_ACCESS_REVOKED`, remaining queued commands for that household are replayed one-by-one with repeated toasts instead of being purged once. `purgeHouseholdQueries` also leaves `households()`, `list()`, `store()`, `items()`, and `sections()` cached.
- **Fix:** Add `householdId: string` to `ListDetail['store']` and populate `householdId` on every enqueued command; in `outbox-engine.ts`, on `HOUSEHOLD_ACCESS_REVOKED` / `MEMBERSHIP_REVOKED`, purge remaining commands for that `householdId` (or `listId`) and call `purgeHouseholdQueries`; expand `purgeHouseholdQueries` to invalidate/remove `households()` and cached store/list/items/sections queries for that household.
- **Test:** In `offline-hooks.test.tsx` + `outbox-engine.test.ts`, verify feature-hook enqueued commands carry `householdId`, `HOUSEHOLD_ACCESS_REVOKED` purges all remaining commands for that household with a single rejection notification, and `purgeHouseholdQueries` clears `households()` + list/store caches.

### [M-1] `IdempotencyService` omits planned 7-day lazy prune (`ProcessedCommand` grows unbounded)
- **Severity:** MEDIUM | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/server/src/shared/idempotency.service.ts:24-75`
- **Problem:** `ProcessedCommand` defines `@@index([createdAt])` for the 7-day lazy prune specified in `plan.md` (D1), but `IdempotencyService` never deletes expired rows.
- **Fix:** Add a throttled fire-and-forget lazy prune (`deleteMany({ where: { createdAt: { lt: cutoff } } })`) with `.catch((err) => this.logger.warn(...))` (`ERR-09`).
- **Test:** In `apps/server/test/lists/idempotency.spec.ts`, seed a `ProcessedCommand` older than 7 days and assert it is pruned after an idempotent request.

### [M-2] `ListsService.getLists` and `HouseholdOverviewService` count soft-deleted `ListItem` rows in `_count.items`
- **Severity:** MEDIUM | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/server/src/lists/lists.service.ts:146-149`, `apps/server/src/household-overview/household-overview.service.ts:30-34`
- **Problem:** `_count: { select: { items: true } }` omits `{ where: { deleted: false } }` (`DATA-01`), so removed items remain counted in list item badges.
- **Fix:** Change both to `_count: { select: { items: { where: { deleted: false } } } }`.
- **Test:** In `apps/server/test/lists/remove-idempotent.spec.ts` (or `state-machine.spec.ts`), remove an item and assert `GET /lists/store/:storeId` returns decremented `_count.items`.

### [M-3] `IdempotencyService` catches any `P2002` and `addItemToList` can 500 on cross-store/cross-list client ID collision
- **Severity:** MEDIUM | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/server/src/shared/idempotency.service.ts:64`, `apps/server/src/lists/lists.service.ts:243-298,328-359`
- **Problem:** A `clientItemId`/`clientListItemId` colliding with an ID in another store/list triggers Prisma `P2002`, which `IdempotencyService` catches as a `ProcessedCommand` race and rethrows as HTTP 500 (causing infinite outbox `5xx` retries).
- **Fix:** Scope `P2002` handling in `IdempotencyService` strictly to `tx.processedCommand.create(...)` (or check target), and in `ListsService.addItemToList` fall back to a server-generated `cuid()` if a client-supplied ID already exists on another store/list (the outbox remaps canonical IDs from the response).
- **Test:** In `apps/server/test/lists/client-ids.spec.ts`, pass a `clientItemId`/`clientListItemId` belonging to another store/list and assert 201 with a fresh canonical ID (no 500).

### [M-4] `clearAllLocalData` / `OutboxStore.clear()` does not notify active subscribers
- **Severity:** MEDIUM | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/web/src/core/query/legacy-cleanup.ts:78-92`, `apps/web/src/core/query/useClearLocalData.ts:12-20`, `apps/web/src/core/outbox/store.ts:289-291`
- **Problem:** `clearAllLocalData` deletes IndexedDB behind `OutboxStore`'s back and `OutboxStore.clear()` doesn't call `this.emit()`, leaving `"N changes pending"` stuck after `"Clear local cache & resync"` SPA navigation.
- **Fix:** Call `this.emit()` in `OutboxStore.clear()`, expose `OutboxEngine.clear()` (clearing retry timers too), and call `await engine.clear()` in `useClearLocalData()` and `SettingsForm` logout.
- **Test:** In `apps/web/src/core/outbox/__tests__/outbox-store.test.ts` + `settings-form.test.tsx`, verify `clear()` notifies subscribers and resets `pendingCount` to `0`.

### [M-5] `LiveRoot` unmounts `OfflineAuthenticatedShell` immediately on `window` `online`, racing with `OutboxProvider` flush and uninitialized OIDC
- **Severity:** MEDIUM | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/web/src/routes/__root.tsx:137-164`, `apps/web/src/core/auth/OfflineAuthenticatedShell.tsx:26-34`
- **Problem:** On `window` `online`, `LiveRoot` immediately flips `setUseOfflineShell(false)`, unmounting `OfflineAuthenticatedShell` + `OutboxProvider` mid-flush and mounting `OidcInitializationGate` even if `bootstrapOidc()` failed during offline cold boot.
- **Fix:** Remove the duplicate `online` listener in `OfflineAuthenticatedShell` and coordinate the transition in `LiveRoot`: only swap out `OfflineAuthenticatedShell` after live OIDC initializes/renews, or trigger a clean reload once online if `bootstrapOidc()` never initialized.
- **Test:** In `apps/web/src/core/auth/__tests__/OfflineAuthenticatedShell.test.tsx`, verify no duplicate/uncoordinated online unmount race.

### [M-6] Multi-tab `localStorage` fallback lock does not renew its 30s lease during long flushes
- **Severity:** MEDIUM | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/web/src/core/outbox/lock.ts:45,89-134`
- **Problem:** `createLeaseRunner` sets `expiresAt = now() + 30_000` once; a flush lasting >30s on slow cellular allows a second tab to acquire the lease concurrently.
- **Fix:** Renew the lease on an interval (`leaseMs / 3`) while `fn()` runs and clear the timer in `finally`.
- **Test:** In `apps/web/src/core/outbox/__tests__/outbox-lock.test.ts`, advance fake timers past `leaseMs` while `fn()` is pending and assert a second tab cannot acquire the lease.

### [L-1] Uncalled duplicate Slice 1 routes & unused `RemoveItemSchema`/`ListIdSchema`
- **Severity:** LOW | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/server/src/households/households.controller.ts:17-31`, `apps/server/src/lists/lists.controller.ts:61-76,133-151,172-188`, `apps/_shared/dtos/src/index.ts:79-89`, `apps/server/test/{households/household-view,lists/idempotency}.spec.ts`
- **Problem:** Duplicate REST routes added in Slice 1 have zero callers in `apps/web`, `RemoveItemSchema`/`ListIdSchema` remain in `@grocerun/dto`, and `household-view.spec.ts` / `idempotency.spec.ts` test the unused routes instead of `GET /households`, `PATCH /lists/items/toggle`, and `PATCH /lists/items/quantity`.
- **Fix:** Remove unused `RemoveItemSchema`/`ListIdSchema` (and dead duplicate routes if undesired) and ensure `household-view.spec.ts` & `idempotency.spec.ts` test the live routes (`GET /households`, `PATCH /lists/items/toggle`, `PATCH /lists/items/quantity`).
- **Test:** Existing server integration suite updated to hit live routes.

### [L-2] New Playwright specs mix role/text selectors with `data-testid`; `apps/e2e/README.md` count mismatch
- **Severity:** LOW | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/e2e/tests/{offline-outbox,revocation,account-switch}.spec.ts`, `apps/e2e/README.md:9,26`
- **Problem:** `apps/e2e/README.md` states `19` tests instead of `21` (`shopping-journey.spec.ts` has `7`, not `6`); a few new assertions use `getByRole`/`getByText` instead of `data-testid`.
- **Fix:** Update `apps/e2e/README.md` counts to `21` (`7` for `shopping-journey.spec.ts`); optionally tighten selectors to `data-testid`.
- **Test:** `./scripts/run-e2e.sh` (local-only).

### [L-3] Stale pre-pivot RxDB comments in 5 web files
- **Severity:** LOW | **Scope:** `code` | **Disposition:** FIXED
- **Location:** `apps/web/src/core/auth/session.ts:151`, `apps/web/src/features/lists/hooks/useCompleteAndCreateList.ts:64`, `apps/web/src/features/lists/components/{EditItemDialog.tsx:57,ListItemRow.tsx:76-180}`, `apps/web/src/core/diagnostics/event-bus.ts:4`
- **Problem:** Comments still reference RxDB replication/subscriptions that no longer exist (`STR-09`).
- **Fix:** Update or remove the 5 stale comments.
- **Test:** `standard-only` (comments only).

---

## Checked and Cleared & Positive Notes

- **Clean RxDB & server sync retirement:** Zero `rxdb`/`dexie`/`z-schema` imports or deps; all 12 server pull/push sync files removed; main bundle reduced `-21.7%` (`1,085 kB` → `853.24 kB`).
- **Server transactions & access control:** `addItemToList` interactive `$transaction` + natural-key restore + `idempotentMerge`, `removeItemFromList` access check before idempotent `200`, `GET /items/store/:storeId` `AccessService` + `take: 2000`, `ProcessedCommand` `@@id([userId, key])` 2xx-only persistence.
- **Pure `select` overlay & canonical ID remapping:** Cleanly handles `add -> toggle -> quantity`, `add -> remove`, and mid-flush SSE refetch without flicker.
- **Foreground-only SSE & PWA Workbox config:** Hidden-tab close, 20s watchdog, `/config.js` SWR, `/api/*` `NetworkOnly`, `webcrypto-liner*` excluded, deferred SW registration guarding OIDC callback params.
- **E2E harness:** Eliminated `ECONNRESET` and 12-subprocess reset; `21/21` Playwright E2E passing with zero `waitForTimeout` or conditional guards.

---

## Verification / Done Gate

- `npm run lint` — exit 0 (CI)
- `npm run typecheck` — exit 0 (CI)
- `npm test` — exit 0 (`358` tests: `60` dto + `114` server + `184` web) (CI)
- `npm run build` — exit 0 (`853.24 kB` main + `dist/sw.js`) (CI)
- `./scripts/run-e2e.sh` — exit 0 (`21/21` Playwright E2E passed, local-only)
