# Deep Audit: GROCERUN-64 — Collaborative Shopping

**Branch:** `feat/grocerun-64-collaborative-shopping`
**Date:** 2026-08-05
**Scope:** 26 changed files, 941 insertions, 408 deletions
**Commit:** `7855da9 feat(grocerun-64): replace exclusive shopping lock with collaborative shopping`

---

## Section 1 — Summary

This implementation removes exclusive `assignedTo`/shopping-lock ownership from the entire stack — server persistence, REST lifecycle, sync protocol, RxDB schema, and UI — replacing it with household-authorised collaborative shopping. Any household member can now mutate a `PLANNING` or `SHOPPING` list; `COMPLETED` lists remain immutable. The change is bounded, correct, and well-tested across server integration (153 tests), web component (103 tests), DTO validation (52 tests), and Playwright e2e (7 tests including a two-browser-context collaboration journey).

Two oracle-reviewed security hardening fixes (canonical-parent authorization in sync push, and access-check ordering in REST mutations) were included within scope. No substantive defects were found. The implementation is clean, the test coverage is thorough, and the boundary with deferred downstream tickets (GROCERUN-63, 66, 68, 70, 72, 73) is clearly respected.

**Verdict:** ✅ **Approve with nits** — merge after considering LOW items below.

---

## Section 2 — Findings

### A1 — Dead defensive guard in `startShopping`
**Severity:** 🟢 LOW
**File:** `apps/server/src/lists/lists.service.ts:410-413`
**Track:** A (Logic & Correctness)

**Problem:** The guard `if (list.status !== 'PLANNING') throw new BadRequestException(...)` at line 411 is unreachable with the current `ListStatus` enum. Lines 403 and 407 already exhaustively handle `SHOPPING` and `COMPLETED`, leaving only `PLANNING` to reach line 411. The guard's condition can never be true.

This is defensive code that would catch a future enum value. It causes no harm — no incorrect behavior, no performance impact, no security risk. It is dead code in the strictest sense: no input path can trigger it today.

**Fix:** Either remove lines 411-413 (cleanest), or add a comment explaining the defensive intent:
```typescript
// Defensive: catches future status values not yet handled above
```

---

### A2 — Misleading `itemId` naming in `ToggleItemInput`
**Severity:** 🟢 LOW
**File:** `apps/web/src/features/lists/hooks/useLists.ts:49-54, 59`
**Track:** A (Logic & Correctness) / C (React & UI)

**Problem:** The `ToggleItemInput` interface names its identifier field `itemId`, but the value passed is a `listItemId` (the RxDB document primary key), not a catalog item ID. The `deriveDocId: (v) => v.itemId` works correctly because the caller (`ListEditor.handleToggle`) passes `listItem.id` as this value, but the naming misleads future readers into thinking this is the catalog `Item.id`.

Not a bug — the code is functionally correct. Purely a naming clarity issue.

**Fix:** Rename `itemId` to `listItemId` in `ToggleItemInput` (line 50), the `deriveDocId` lambda (line 59), and the caller in `ListEditor.handleToggle` (line 224).

---

### B1 — Identical tombstone shapes for different failure modes
**Severity:** 🟢 LOW
**File:** `apps/server/src/sync/collections/list-item-sync.ts:70-71, 77-80, 85-87`
**Track:** B (Data & Persistence)

**Problem:** The sync push handler returns the same `{ id, updatedAt, _deleted: true }` tombstone shape for three distinct conditions: deleted canonical parent (line 70), inaccessible canonical parent/ForbiddenException (line 79), and completed list (line 86). The client cannot differentiate between "list was deleted," "you lost access," and "list is completed."

This is by design — the sync protocol intentionally does not leak the reason for rejection. The implementation notes acknowledge this. The trade-off is that the client must treat all tombstones identically (remove the local document), which means it cannot show context-specific UI ("This list was completed" vs "Sync error"). This is acceptable for the current protocol but worth noting for future sync UX improvements.

**Fix:** No change needed now. Consider enriching the sync conflict response shape in a future protocol update (out of scope for GROCERUN-64).

---

### C1 — `ListEditor.test.tsx` missing completed-list assertion
**Severity:** 🟢 LOW
**File:** `apps/web/src/features/lists/components/__tests__/ListEditor.test.tsx`
**Track:** C (React & UI)

**Problem:** The test suite covers two scenarios (shopping controls available, observer banner absent) but does not assert that a `COMPLETED`-status list renders read-only with no add-item form and no lifecycle buttons. This coverage gap exists because the `ListItemRow.test.tsx` `disabled states` describe block (lines 184-190) already verifies that read-only rows hide action dropdowns, but the `ListEditor`-level read-only behavior (absence of add-item form, absence of Cancel/Finish buttons) is untested.

**Fix:** Add a third test case to `ListEditor.test.tsx`:
```typescript
it('renders as read-only when list status is COMPLETED', () => {
  const completedList: ListDetail = { ...shoppingList, status: 'COMPLETED' }
  render(<ListEditor list={completedList} />)
  // No add-item form
  expect(screen.queryByRole('textbox', { name: /item name/i })).not.toBeInTheDocument()
  // No lifecycle buttons
  expect(screen.queryByRole('button', { name: /finish/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument()
  // Completed banner present
  expect(screen.getByText(/this trip was completed/i)).toBeInTheDocument()
})
```

---

### E1 — `List.createdAt` populated from `updatedAt`
**Severity:** 🟢 LOW
**File:** `apps/web/src/features/lists/hooks/useListQueries.ts:72`
**Track:** E (Structure & Quality)

**Problem:** The `List` interface defines `createdAt: string` (line 10), but the `useStoreLists` compute function populates it with `list.updatedAt` (line 72). The field name does not match the semantic content. This is pre-existing, not introduced by GROCERUN-64.

**Fix:** Either rename the interface field to `updatedAt` (with callers adjusted) or store the actual `createdAt` from the RxDB document. Out of scope for this ticket but worth a cleanup pass.

---

## Section 3 — Priority Action Items

| # | Severity | Finding | Recommended Action |
|---|----------|---------|-------------------|
| A1 | 🟢 LOW | Dead defensive guard in `startShopping` | Remove or comment the unreachable block |
| A2 | 🟢 LOW | Misleading `itemId` naming in `ToggleItemInput` | Rename to `listItemId` |
| B1 | 🟢 LOW | Identical tombstone shapes | Defer to future sync protocol update |
| C1 | 🟢 LOW | Missing completed-list `ListEditor` test | Add test for COMPLETED read-only behavior |
| E1 | 🟢 LOW | `List.createdAt` populated from `updatedAt` | Defer to cleanup pass |

---

## Section 4 — Test Gaps

No CRITICAL or HIGH findings exist that lack test coverage. The one test gap (C1 — missing completed-list `ListEditor` test) is LOW severity because `ListItemRow.test.tsx` already covers read-only row behavior and the completed-list banner is verified by the Playwright e2e journey.

---

## Section 5 — Positive Notes

1. **Oracle review findings incorporated.** The implementation addresses two security findings identified during review: canonical-parent authorization in sync push (using `current.listId` not client-supplied `listId`) and access-check ordering in REST mutations (`verifyStoreAccess` before state checks). Both are correctly implemented.

2. **Boundary discipline.** The implementation strictly respects the scope boundaries with downstream tickets (63, 66, 68, 70, 72, 73). No sync protocol broadening, no rebase logic, no duplicate-path removal — only ownership removal. This keeps the change auditable and regressions isolatable.

3. **Test architecture.** The test helpers (`agentAs`, `seedSecondMember`, `TestIdentity`) enable clean multi-member scenarios. The sync tests cover canonical-parent authorization edge cases (spoofed `listId`, deleted parent, cross-household, completed parent) comprehensively. The e2e test uses two independent browser contexts with separate tokens instead of mocking — the highest-fidelity collaboration test possible without running two browsers.

4. **`startShopping` idempotency.** Returning `{ success: true }` without a write or SSE broadcast when already `SHOPPING` is the correct implementation — it avoids spamming household members with no-op updates.

5. **Inaccessible parent tombstone in sync.** Catching `ForbiddenException` and returning a synthetic tombstone (rather than letting the 403 propagate) correctly prevents canonical data leakage through the sync protocol.

6. **RxDB migration strategy.** Using `RxDBMigrationPlugin` with a version-1 strategy (strip `assignedTo`) preserves cached RxDB data rather than forcing a database reset. The implementation correctly registers the plugin before `addCollections` and does not use `resetRxDb()`.

7. **Deleted file cleanup.** `shopping-lock.ts` and its test suite `shopping-lock.spec.ts` are fully deleted — no orphaned imports, no `@ts-ignore`, no commented-out blocks "just in case."

8. **Iteration over rows.** While `pushListItems` iterates sequentially (not parallel), the implementation notes correctly defer performance optimization to GROCERUN-63 (sync input validation/order hardening).

---

## Verification

- **Server tests:** 153/153 pass (15 files) ✅
- **Web tests:** 103/103 pass (12 files) ✅
- **DTO tests:** 52/52 pass (cached) ✅
- **Lint:** clean across all workspaces ✅
- **Build:** passes ✅
- **Typecheck:** passes ✅
- **E2E:** 7/7 pass (per implementation notes) ✅

---

*Review conducted using the grocerun-deep-reviewer methodology: 5-track parallel analysis (Logic & Correctness, Data & Persistence, React & UI, Security & Observability, Structure & Quality).*
