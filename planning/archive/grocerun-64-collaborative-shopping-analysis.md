# Ticket Analysis: GROCERUN-64 — Collaborative Shopping

**Status:** implementation-ready analysis  
**Source:** Plane `GROCERUN-64`, [Architecture Simplification Implementation Path](architecture-simplification-implementation-path.md)  
**Recommended branch:** `refactor/collaborative-shopping`

## Clarity Assessment

| Dimension | Assessment |
| --- | --- |
| Goal clarity | Clear: replace exclusive shopper ownership with authorised household collaboration. |
| Acceptance criteria | Clear: `PLANNING` and `SHOPPING` are collaboratively editable; `COMPLETED` is immutable; same-row conflicts use existing server-wins reconciliation. |
| Technical scope | Clear: Prisma, NestJS lists/sync, RxDB, list UI, and tests. |
| Dependencies | No entry dependency. This establishes semantics required by `GROCERUN-68` and `GROCERUN-63`. |
| Test strategy | Clear: server integration and sync tests are primary; targeted component coverage and one two-user browser journey complete the ticket. |

**Verdict: PROCEED.**

## Accepted Contract

1. Authorised household members may mutate list items while a list is `PLANNING` or `SHOPPING`.
2. `COMPLETED` lists are immutable at both REST and sync boundaries.
3. List lifecycle remains server-authoritative:
   - `startShopping`: `PLANNING` to `SHOPPING`; repeat calls while already `SHOPPING` succeed without changing state (idempotent).
   - `cancelShopping`: `SHOPPING` to `PLANNING` for any authorised household member.
   - `completeList`: retain the existing accepted ability to complete either active state, subject to membership and non-completed status. Replication-safe completion is explicitly deferred to `GROCERUN-73`.
4. `List.assignedTo`, OIDC-subject ownership plumbing, and observer-only UI are removed.
5. Same-row collisions continue to return the canonical master document through the existing `assumedMasterState` conflict path. Do not introduce a merge algorithm, CRDT, lease, item claiming, or new conflict policy.
6. The status transition is the authoritative source of shopping mode. The frontend may make completed lists read-only for UX, but the server remains the enforcement point for stale or offline clients.

## Current Integration Map

### Persistence and server lifecycle

| Area | Current behavior | Required change |
| --- | --- | --- |
| `apps/server/prisma/schema.prisma:104-121` | `List.assignedTo` persists the lock holder. | Remove the field with a new Prisma migration. Never alter the historical add-column migration. |
| `apps/server/src/shared/shopping-lock.ts` | Implements `COMPLETED`, missing-lock, and other-holder decisions. | Delete it; the exclusive policy ceases to exist. |
| `apps/server/src/shared/access.service.ts:61-81` | Wraps lock results in REST exceptions. | Remove `assertShoppingLock`; retain store and household membership checks. |
| `apps/server/src/lists/lists.controller.ts:46-100` | Passes `user.sub` to every item and lifecycle service method. | Pass only `user.userId`; remove OIDC-sub ownership plumbing. |
| `apps/server/src/lists/lists.service.ts:135-445` | Item mutations and lifecycle commands enforce ownership; start sets and finish/cancel clear `assignedTo`. | Preserve membership, state validation, transactions, and SSE notifications; remove all ownership checks and field writes. Make `startShopping` idempotent for `SHOPPING`. |

### Sync protocol and convergence

| Area | Current behavior | Required change |
| --- | --- | --- |
| `apps/server/src/sync/sync.controller.ts:57-82` | Forwards `user.sub` as a lock ID. | Remove the extra argument; do not change validation or collection-policy work reserved for `GROCERUN-63`/`71`. |
| `apps/server/src/sync/sync.service.ts:98-128` | Carries optional `shoppingLockId` to `listItem` push. | Simplify the public and internal push signatures to user identity only. |
| `apps/server/src/sync/collections/list-item-sync.ts:45-220` | Reads `assignedTo`, rejects other shoppers with synthetic tombstones, and has a missing-lock warning. | Retain canonical-parent membership checks and completed-list tombstones; remove lock selection, branches, warning, and ownership tombstones. Retain existing assumed-master and duplicate canonical-row conflict handling unchanged. |
| `apps/server/src/sync/collections/list-sync.ts:34-51` | Serializes `assignedTo` to browser replicas. | Remove it from the sync document shape. |

### Browser data and UI

| Area | Current behavior | Required change |
| --- | --- | --- |
| `apps/web/src/core/rxdb/schema.ts:124-148` | Optional `assignedTo` is part of `ListDocType` and an RxDB v0 schema. | Remove it and raise the list schema version to `1` with an explicit version-`1` migration strategy that strips the obsolete property without discarding the whole database. |
| `apps/web/src/core/rxdb/database.ts:13-34,169-219` | Registers the list collection; `resetRxDb()` globally destroys the database. | Register `RxDBMigrationPlugin` from `rxdb/plugins/migration-schema`, then supply the version-`1` `migrationStrategies` entry when adding `lists`. Do not use `resetRxDb()` or rename `RXDB_NAME` as this ticket's production migration: either loses unrelated cached data or queued writes and conflicts with later account-scope work. |
| `apps/web/src/features/lists/hooks/useListQueries.ts:7-178` | Projects `assignedTo` into list and detail view models. | Remove it from interfaces and RxDB projections. Preserve the current RxDB-first queries and their exceptional remote fallback; changing convergence is `GROCERUN-72`. |
| `apps/web/src/features/lists/hooks/useLists.ts:14-150` | Mirrors REST-created `assignedTo` into RxDB; lifecycle hooks re-pull list and item collections. | Remove the field mapping. Keep lifecycle REST commands and re-pulls unchanged. |
| `apps/web/src/features/lists/components/ListEditor.tsx:24-535` | Reads OIDC identity, computes holder state, blocks item edits, renders observer banner, and disables cancel/finish for non-holders. | Remove identity reads, lock calculations, lock-specific toasts/banner/disabled controls, and `isLocked` props. Retain completed read-only behavior, status-specific UI, wake lock, local-first mutations, and server command hooks. |
| `apps/web/src/features/lists/components/ListItemRow.tsx:37-265` | `isLocked` suppresses row interactions and styles rows as locked. | Delete `isLocked`; interaction disabling becomes `isReadOnly` only. |
| `apps/web/src/test/test-fixtures.ts:13-31` | Test list fixture requires `assignedTo`. | Remove the obsolete fixture field. |

### Tests and documentation

| Area | Required change |
| --- | --- |
| `apps/server/test/helpers.ts` | Add a reusable second authenticated user and a helper that seeds both users into one household. Preserve real AuthGuard/test-JWT coverage; do not mock the guard. |
| `apps/server/test/shared/shopping-lock.spec.ts` | Delete the lock-only unit suite with the deleted policy. Do not replace it with a trivial status helper unless one is genuinely needed after refactoring. |
| `apps/server/test/lists/state-machine.spec.ts` | Replace assignment/holder assertions with two-member authorised lifecycle and REST mutation coverage; preserve completed immutability and invalid-transition tests. |
| `apps/server/test/sync/listitem-push.spec.ts` | Replace other-holder/missing-lock cases with two-member collaborative pushes, same-row canonical conflict handling, and completed-list rejection. |
| `apps/web/src/features/lists/components/__tests__/ListItemRow.test.tsx` | Remove lock-state tests and assert completed read-only behavior remains the only interaction gate. Add `ListEditor` coverage for a household member who did not start shopping, proving controls remain available. |
| `apps/e2e/tests/shopping-journey.spec.ts` | Add one API-seeded, two-browser-context collaboration journey. Replace existing `waitForTimeout` usage touched by this work with deterministic UI/network assertions, per testing standards. |
| Canonical docs | `ADR 007`, `shopping-mode-lock.md`, `shopping-list-state-machine.md`, `rxdb-sync-protocol.md`, `rules/auth.md`, and `rules/rxdb.md` describe the obsolete lock. Record the exact documentation debt in the ticket/implementation notes; final canonical reconciliation belongs to `GROCERUN-66`. |

## Recommended Design

### Option A — UI-only removal

Remove `assignedTo` from the UI but retain server lock enforcement.

**Rejected:** a stale or direct client remains forbidden, so the product contract is false and sync cannot support collaboration.

### Option B — Coordinated contract removal (recommended)

Remove the ownership field and checks in one bounded, backward-compatible application release; preserve all existing state, membership, push, SSE, and server-wins mechanisms except the exclusive branch.

**Pros:** satisfies the ticket with a small authority-boundary change; preserves offline queues; avoids pre-empting tickets 63, 68, 70, 72, and 73.  
**Risk:** medium, primarily around RxDB schema migration and concurrent rollout.  
**Effort:** large, full-stack but bounded.

### Option C — Broader sync/lifecycle redesign

Simultaneously make sync server-ordered, replace REST mutation paths, redesign rebase behavior, and make completion replication-safe.

**Rejected:** duplicates the intentional scope of `GROCERUN-63`, `68`, `70`, `72`, and `73`, creates hotspot collisions, and makes regressions difficult to isolate.

## Implementation Plan

### 1. Establish migration and two-user test support first

1. Extend `apps/server/test/helpers.ts` with named second-user constants, parameterised `makeTestToken(userId, email)` support, an authenticated-agent helper, and a fixture helper that connects both test users to one household.
2. Update the state-machine and sync tests to demonstrate the desired behaviour before deleting production code:
   - member A starts shopping and member B can add, toggle, update quantity, remove, cancel, and complete where the lifecycle state permits;
   - cross-household requests remain `403`;
   - all completed-list REST mutations are rejected;
   - member B's sync push to A's shopping list is accepted;
   - a stale same-row push receives the existing canonical master document, not a lock tombstone.
3. Keep completion-race, rebase, timestamp-order, and invalid-sync-payload cases out of this ticket; record them as downstream ownership of 68, 73, and 63.

### 2. Remove ownership from the persistence and REST lifecycle contract

1. Delete `assignedTo` from the server `List` model and generate a new migration with `npx prisma migrate dev --name remove-list-assigned-to`. Review generated SQLite SQL; do not modify prior migrations.
2. Remove `shopping-lock.ts` and `AccessService.assertShoppingLock()`.
3. Change every affected `ListsService` method to accept only `userId` and preserve `verifyStoreAccess()` before the mutation.
4. Delete lock checks and `assignedTo` data writes in add, toggle, quantity, remove, cancel, and complete flows. Keep the explicit completed checks and current transaction/SSE behaviour.
5. Change `startShopping` as follows:
   - `PLANNING` updates to `SHOPPING` and broadcasts;
   - `SHOPPING` returns `{ success: true }` without another write/broadcast;
   - `COMPLETED` returns the existing user-facing 400 error.
6. Simplify controller calls to stop reading/passing `user.sub` for lists.

### 3. Remove ownership from sync without changing later protocol policy

1. Remove the lock argument from `SyncController`, `SyncService.push`, and `pushListItems`.
2. In `pushListItems`, select only `storeId` and `status`; retain the canonical-parent access check.
3. Retain the completed-list synthetic tombstone response and inaccessible/deleted-parent tombstones. Remove only `LOCKED_BY_OTHER` and `MISSING_LOCK` behavior.
4. Preserve current assumed-master-state conflict and duplicate canonicalisation logic exactly. This ticket does not make timestamps server-owned, validate raw sync payloads, or change collection push policy.
5. Remove `assignedTo` from `listToSyncDoc`.

### 4. Migrate browser schema and remove observer-only UX

1. Update `ListDocType`, `listSchema`, query projections, direct REST-to-RxDB mapping, and fixtures to omit `assignedTo`.
2. Import and register `RxDBMigrationPlugin` from `rxdb/plugins/migration-schema`; raise `listSchema.version` to `1`; pass `migrationStrategies: { 1: (oldDoc) => { const { assignedTo: _removed, ...doc } = oldDoc; return doc } }` in the `lists` collection registration. RxDB 16.21.1 supports this collection-creation shape. Test the upgrade against a seeded previous-version collection if the test environment can exercise IndexedDB migrations.
3. Simplify `ListEditor` to derive mutability exclusively from `list.status === 'COMPLETED'`:
   - remove `useOidc`/cached-user imports and all holder state;
   - remove the observer banner and lock-specific error copy;
   - enable add, quantity, toggle, remove, cancel, and finish controls for any authorised viewer of a non-completed list;
   - preserve status-specific planning/shopping presentation and wake-lock behavior.
4. Remove the `isLocked` prop, styles, and gates from `ListItemRow`.

### 5. Complete verification and safe rollout

1. Deploy server and web together. During rollout, a new web client should tolerate a temporarily present `assignedTo` field; the server may remove the field only after the web bundle with status-only UI is available. The migration itself should preserve browser data rather than forcing reset.
2. Run the focused suites, then `npm test`, `npm run lint`, and the affected Playwright journey(s).
3. Run the required Aikido security scan for the implementation changes.
4. Update Plane `GROCERUN-64` with the implemented contract, test evidence, and documentation debt. Only then move it from Backlog to Todo/In Progress according to the programme workflow.

## Test Strategy

### Unit tests

- **Needed:** no replacement pure lock-helper test if the helper is deleted.
- **DTO tests:** no direct `assignedTo` DTO change exists; retain existing DTO validation. Do not add speculative lifecycle DTOs as part of this ticket.

### Server integration tests

**Needed and primary evidence.** Use real SQLite and real test JWTs.

- Two members of one household can each mutate a shopping list via each affected REST endpoint.
- A member can cancel and complete another member's started list.
- `startShopping` is idempotent when already shopping; it still rejects completed lists.
- Completed lists reject add/toggle/quantity/remove through REST.
- Cross-household access remains forbidden.
- Two members can push list-item updates to a shopping list.
- Same-row stale push returns the canonical server row; completed push remains rejected through the current protocol-safe response.

### Web component tests

**Needed.**

- A completed row is non-interactive.
- A shopping row has no ownership-specific disabled state.
- `ListEditor` for a shopping list renders no observer banner and leaves collaborative item/lifecycle actions enabled.

### Playwright journey

**Needed: one small critical collaboration flow.**

API-seed two users in one household, open two independent contexts, start shopping in A, mutate an item in B, and assert A converges. Also confirm B can see and invoke the active-list controls. Keep offline/rebase and completion-pending-write scenarios for their owning tickets.

### Manual/UAT

1. Sign in as two household members in separate profiles.
2. Start shopping in one profile and confirm the other profile has no observer banner or disabled controls.
3. Add/check/alter/remove items from both profiles and confirm convergence.
4. Complete from either profile; verify both profiles render an immutable completed list.

## Dependencies, Boundaries, and Risks

- `GROCERUN-68` follows this ticket and decides queued-write/rebase outcomes. Do not invent those outcomes here.
- `GROCERUN-63` owns sync input validation, server-owned ordering, checkpoint pagination, and final conflict-response hardening. Do not broaden the sync API in this ticket.
- `GROCERUN-70` removes duplicate REST shopping mutation paths. Preserve them here; only remove ownership enforcement.
- `GROCERUN-72` owns REST-to-RxDB convergence. Preserve existing re-pull/direct mapping behaviour except removal of the obsolete field.
- `GROCERUN-73` owns completion safety with queued/concurrent/offline writes. Do not claim this implementation solves that race.
- `GROCERUN-62`, `65`, and `48` share `database.ts`; do not rename the database or add account lifecycle work here.
- The current working tree has user-created, untracked planning files and `config.json`. Do not include unrelated files in the ticket change.

## Documentation Impact Guess

Record (rather than reconcile) the supersession of the exclusive-lock portions of ADR 007, shopping-lock design, lifecycle design, RxDB protocol, auth rules, and RxDB rules. `GROCERUN-66` is the designated final reconciliation ticket after programme behavior is frozen.

## Implementation Notes

Branch: `feat/grocerun-64-collaborative-shopping` (not committed; user has not requested a commit).

### What was built

**Server persistence/REST:**
- Removed `assignedTo String?` from `List` in `apps/server/prisma/schema.prisma`.
- Created migration `20260804120000_remove_list_assigned_to` (SQLite table-rebuild dropping the column). Applied to dev.db and test.db via `prisma db execute`; did not reset dev.db (had pre-existing drift on `Notification` table unrelated to this work).
- Deleted `apps/server/src/shared/shopping-lock.ts` and its unit suite `apps/server/test/shared/shopping-lock.spec.ts`.
- `apps/server/src/shared/access.service.ts`: removed `assertShoppingLock` and the `checkShoppingLock` import. `verifyStoreAccess` and `verifyHouseholdAccess` unchanged.
- `apps/server/src/lists/lists.service.ts`: dropped `assignedToId` parameters from `addItemToList`, `toggleListItem`, `updateListItemQuantity`, `removeItemFromList`, `completeList`, `startShopping`, `cancelShopping`; dropped every `assertShoppingLock` call; dropped all `assignedTo` writes (completeList, startShopping, cancelShopping). `startShopping` is now idempotent for `SHOPPING` (returns `{ success: true }` without a write or broadcast) and rejects only `COMPLETED` with 400. Removed the 409 `ConflictException` branch.
- `apps/server/src/lists/lists.controller.ts`: dropped `user.sub` from all item/lifecycle calls; passes only `user.userId!`.
- **Access-check ordering fix (from oracle review):** `verifyStoreAccess` is now invoked before the completed-state check in `toggleListItem`, `updateListItemQuantity`, `removeItemFromList`, and `completeList`. Non-members receive 403 before any 400, preventing state inference.

**Sync protocol:**
- `apps/server/src/sync/sync.controller.ts`: dropped `user.sub` argument from `syncService.push()`.
- `apps/server/src/sync/sync.service.ts`: dropped `shoppingLockId?` parameter from `push()`; `case 'listItem'` now calls `pushListItems(deps, rows, userId)` directly.
- `apps/server/src/sync/collections/list-item-sync.ts`: dropped `shoppingLockId` arg; dropped `assignedTo` from the parent-list `select` (now `{ storeId, status }`); removed the lock-check block and the `Logger`/`checkShoppingLock` imports. Completed-list rejection is preserved by checking `list.status === 'COMPLETED'` directly and returning a tombstone conflict. `assumedMasterState` conflict and duplicate-canonicalisation logic unchanged.
- **Canonical-parent authorization fix (from oracle review):** existing rows are now authorized against `current.listId` (the canonical parent), not the client-supplied `listId`. A client cannot spoof an accessible active `listId` to mutate a row belonging to another household or a completed list. Inaccessible canonical parents return a synthetic tombstone (no canonical data leak). Deleted canonical parents also return a synthetic tombstone.
- `apps/server/src/sync/collections/list-sync.ts`: removed `assignedTo` from the `listToSyncDoc` parameter and the spread.

**Browser data/UI:**
- `apps/web/src/core/rxdb/schema.ts`: removed `assignedTo` from `ListDocType`; bumped `listSchema.version` to `1`; removed the `assignedTo` property from the schema.
- `apps/web/src/core/rxdb/database.ts`: imported `RxDBMigrationPlugin` from `rxdb/plugins/migration-schema`; registered via `addRxPlugin(RxDBMigrationPlugin)` near the dev-mode block; added `migrationStrategies: { 1: (oldDoc) => { const { assignedTo: _removed, ...doc } = oldDoc; return doc } }` to the `lists` collection config. `RXDB_NAME` unchanged; `resetRxDb()` not invoked.
- `apps/web/src/features/lists/hooks/useListQueries.ts`: removed `assignedTo` from `List` and `ListDetail` interfaces and from `useStoreLists`/`useListDetail` projections.
- `apps/web/src/features/lists/hooks/useLists.ts`: removed the `assignedTo` spread in `useCreateList`.
- `apps/web/src/test/test-fixtures.ts`: removed `assignedTo` from `TestList` and `buildList`.
- `apps/web/src/features/lists/components/ListEditor.tsx`: removed `useOidc`/`getCachedAppUser` imports, `authSubject`, `isLockHolder`, `isShoppingLockedForOtherUser`; removed the observer banner; removed all `if (isShoppingLockedForOtherUser)` early-returns and lock-specific toast copy; removed `isLocked` props passed to `ListItemRow`. Cancel and Finish buttons are enabled for any authorised member of a non-completed list. `isReadOnly` (COMPLETED) remains the only interaction gate; `useScreenWakeLock(isShoppingMode)` preserved.
- `apps/web/src/features/lists/components/ListItemRow.tsx`: removed `isLocked` prop; `isInteractionDisabled = isReadOnly` only; removed `opacity-70` lock styling.
- `apps/web/prisma/schema.prisma`: removed the legacy duplicate `assignedTo String?` (kept in sync with the server schema).

**Tests:**
- `apps/server/test/helpers.ts`: added `TEST_USER_ID_2`, `TEST_USER_EMAIL_2`, `TestIdentity`, parameterised `makeTestToken(identity?)`, `agentAs(app, identity)`, `seedSecondMember(prisma)`. Original `agent(app)` and `seedBaseFixtures` unchanged.
- `apps/server/test/lists/state-machine.spec.ts`: rewritten — collaborative shopping (second member can add/toggle/qty/remove on a SHOPPING list started by the first); idempotent `startShopping` for same and other member; cross-household 403 precedence for add/start/cancel; completed immutability; repeat-completion does not increment `purchaseCount`.
- `apps/server/test/sync/listitem-push.spec.ts`: rewritten — collaborative two-member push to a SHOPPING list; canonical-parent spoof regression (accessible `listId` + inaccessible row → 403/synthetic tombstone); deleted canonical parent → synthetic tombstone; stale `assumedMasterState.updatedAt` returns the full canonical row.
- `apps/web/src/features/lists/components/__tests__/ListItemRow.test.tsx`: removed `isLocked` tests; `defaultProps` no longer passes `isLocked`.
- `apps/web/src/features/lists/components/__tests__/ListEditor.test.tsx` (NEW): 2 tests — shopping-mode controls remain interactive for a non-starter member; obsolete observer copy is absent.
- `apps/e2e/helpers/test-auth.ts`: seeds a second typed test user; `seedPlaywrightFixtures` returns `secondUser`; `addUserToHousehold` connects via the `_HouseholdToUser` join table.
- `apps/e2e/tests/shopping-journey.spec.ts`: added a two-browser-context collaboration test (A starts shopping, B toggles an item, A converges; B can invoke Cancel). Replaced all `waitForTimeout(400)` touched by this work with deterministic checkbox/count assertions.

### Deviations from Plan

- **`apps/web/prisma/schema.prisma` also updated.** The web workspace had a legacy duplicate Prisma schema used only for the generated client type imports. Removed `assignedTo` there too to keep the generated types consistent. Not in the original integration map but required for type safety.
- **Canonical-parent authorization hardening.** The ticket's "preserve canonical-parent membership checks" language was followed, but the oracle review identified that the existing implementation authorized by the client-supplied `listId` rather than the row's canonical `current.listId`. This was corrected as part of the ticket's acceptance criteria (not broadened scope — it is the membership check the ticket already required, just enforced at the correct point).
- **REST access-check ordering.** The ticket did not explicitly call out the ordering of `verifyStoreAccess` vs. completed-state checks. The oracle review identified that completed-state checks ran first, allowing non-members to infer list state via 400 vs 403. Reordered to verify access first. Treated as a security fix within the ticket's existing "membership" requirement, not a scope expansion.
- **Inaccessible canonical parents return a synthetic tombstone.** The ticket said "retain canonical-parent membership checks." The implementation goes one step further: rather than throwing `ForbiddenException` (which would surface as a 403 in the sync response and leak the existence of a canonical row), the sync path catches the `ForbiddenException` and returns a synthetic tombstone conflict. This preserves the existing protocol contract that sync responses do not leak canonical data for inaccessible parents.

### Gotchas / Rationale

- **SQLite migration is a table rebuild.** SQLite does not support `ALTER TABLE DROP COLUMN` prior to 3.35. The migration creates a new table without `assignedTo`, copies data, drops the old table, and renames. Standard Prisma-generated SQL.
- **`startShopping` idempotency returns `{ success: true }` without a write or broadcast.** A write would be a no-op (status already `SHOPPING`) and a broadcast would spam household members with an unchanged document. The idempotent path is silent.
- **`RxDBMigrationPlugin` registration must happen before `addCollections`.** The plugin must be registered on the database instance before collections are added so the migration strategies are applied during collection creation. Registered in the dev-mode block but the plugin itself is dev+prod safe.
- **`migrationStrategies` key is the target version number.** `1` means "migrate from v0 to v1." The strategy strips `assignedTo` and returns the rest of the document unchanged. The `_removed` variable is named with an underscore prefix to signal it is intentionally unused.
- **`clearDomainData` preserves User/Household rows.** This is why `seedSecondMember` can upsert safely in `beforeEach` — the second user and household membership survive the data wipe between tests.
- **Aikido false positive on `apps/e2e/helpers/test-auth.ts:17`.** The `addUserToHousehold` function builds SQL via `sqlString()` which doubles single quotes (standard SQLite escaping). All values are hardcoded test constants. The file is test-only infrastructure. Documented as a false positive; no production code is affected.

### Test Notes

- **Server:** 153/153 pass (15 files). State-machine: 26 tests. Listitem-push: 16 tests. Full suite: `npm test --workspace=apps/server`.
- **Web:** 103/103 pass (12 files). ListEditor: 2 tests. ListItemRow: 14 tests. Full suite: `npm test --workspace=apps/web`.
- **DTO:** 52/52 pass.
- **E2E:** 7/7 pass (including the two-browser collaboration journey). `npm run e2e:run -w e2e -- shopping-journey.spec.ts`.
- **Lint:** clean across all workspaces.
- **Build:** passes (server + web + dto).
- **Typecheck:** passes.
- **Aikido scan:** 1 finding — false positive SQL injection pattern in `apps/e2e/helpers/test-auth.ts:17` (test-only, hardcoded constants, proper escaping). No production code findings.

### Follow-Ups

- **GROCERUN-66 (canonical doc reconciliation):** ADR 007, `shopping-mode-lock.md`, `shopping-list-state-machine.md`, `rxdb-sync-protocol.md`, `rules/auth.md`, `rules/rxdb.md` all describe the obsolete exclusive lock. These need to be updated to reflect collaborative shopping. Recorded as documentation debt; final reconciliation belongs to GROCERUN-66.
- **RxDB executable v0→v1 IndexedDB migration test:** Deferred. The migration strategy is registered and logically correct, but an executable test that loads a v0 IndexedDB database and verifies the migration strips `assignedTo` without data loss would provide additional confidence. Optional; the migration is a one-line destructure.
- **GROCERUN-63 (sync input validation/order hardening):** Out of scope. The sync API still accepts client-supplied `listId` for new-row creation; canonical-parent authorization is enforced for existing rows only.
- **GROCERUN-68 (queued-write/rebase):** Out of scope. No rebase logic added.
- **GROCERUN-70 (duplicate REST shopping mutation removal):** Out of scope. REST shopping mutation paths preserved.
- **GROCERUN-72 (REST→RxDB convergence):** Out of scope. Re-pull/direct mapping preserved except for the removed field.
- **GROCERUN-73 (completion safety with queued/concurrent/offline writes):** Out of scope. Completion is not replication-safe in the presence of queued writes; this ticket explicitly defers that to GROCERUN-73.

## Minimum DoD

### Documentation impact
- Reviewed: yes
- Docs updated: no — canonical reconciliation belongs to GROCERUN-66
- Rationale: ADR 007, shopping-mode-lock.md, shopping-list-state-machine.md, rxdb-sync-protocol.md, rules/auth.md, rules/rxdb.md all describe the obsolete lock. Recording the debt here; GROCERUN-66 will reconcile.

### E2E journey semantics
- Reviewed: yes
- E2E updated: yes — two-browser collaboration journey added; `waitForTimeout` replaced with deterministic assertions
- Rationale: Shopping journey semantics changed (no observer mode); e2e updated to reflect collaborative behavior.

### Overarching goals / architecture
- ADRs/rules/technical designs respected: yes — removed the exclusive lock as specified; did not broaden sync API, convergence, or account-lifecycle scope
- Tension or decision needed: none — all deviations are within the ticket's acceptance criteria

### Verification
- Commands run: `npm test` (server 153, web 103, dto 52), `npm run lint`, `npm run build`, `npx tsc --noEmit`, `npm run e2e:run -w e2e -- shopping-journey.spec.ts` (7/7), Aikido scan
- Deferred verification and reason: RxDB executable v0→v1 IndexedDB migration test (optional; migration is a one-line destructure)

### Review findings
- Fixed: sync canonical-parent authorization bypass; REST access-check ordering; inaccessible canonical parent tombstone; deleted canonical parent tombstone; authorized active parent mismatch regression; REST access precedence for add/start/cancel; deleted-parent test setup (spoofed accessible `listId`); cancel precedence test setup (targeted PLANNING not SHOPPING)
- Deferred: RxDB executable migration coverage (optional)
- Rejected with rationale: none
- User decision needed: whether to commit (user has not requested a commit)
