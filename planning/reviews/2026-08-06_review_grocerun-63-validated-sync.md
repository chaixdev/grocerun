# Review — GROCERUN-63: Validate sync inputs and remove client-clock authority

**Branch:** `feature/grocerun-63-validated-sync`
**Merge base:** `12ffa1d`
**Date:** 2026-08-06
**Reviewer:** Deep Reviewer (automated)
**Prior review:** This document supersedes the initial review of the same branch. Findings F1–F7 from the prior review are tracked through to their current resolution.

---

## Section 1 — Summary

The branch implements Zod validation for sync push documents, server-authoritative timestamps, typed conflict reasons, and soft-delete restoration as DUPLICATE conflicts. The uncommitted working-tree changes successfully address the two CRITICAL findings from the prior review (F1: dead Zod schemas → now wired with `.strict().parse()`; F2: soft-delete ghost documents → now returns canonical row as DUPLICATE conflict). F4 (test assertions for `_conflict_reason`) is also resolved. However, one test is failing: `sse-notify.spec.ts` was updated in commit `0c82ac8` (GROCERUN-64) to expect a multi-member broadcast but its `beforeEach` never seeds the second household member. Additionally, the `createdAt` field was added to `itemToSyncDoc` without updating the RxDB `itemSchema`, creating a contract divergence that could cause dev-mode validation failures. The `assumedMasterState` object is still not validated by collection-specific Zod schemas, leaving the malformed-date → misleading-CONCURRENT_EDIT issue (F5) unresolved.

**Verdict:** 🔁 **Request Changes** — the failing `sse-notify` test (HIGH) must be fixed before merge. The `createdAt`/RxDB schema divergence (MEDIUM) should also be resolved.

---

## Section 2 — Findings

### [N1] — Failing sse-notify test: second household member never seeded
**Severity:** 🟠 HIGH
**File:** `apps/server/test/sync/sse-notify.spec.ts`
**Track:** E

**Problem:** Commit `0c82ac8` updated the SSE notify test to expect `userIds` to include both `TEST_USER_ID` and `TEST_USER_ID_2` (multi-member broadcast). However, the test's `beforeEach` only calls `seedBaseFixtures`, which connects `TEST_USER_ID` to the household. It never calls `seedSecondMember` (helpers.ts:192), which creates and connects `TEST_USER_ID_2`. The test fails with:

```
Expected: ['test-user-id', 'test-user-id-2']
Received: ['test-user-id']
```

CI will fail on this branch. The test was modified for GROCERUN-64 (collaborative SSE broadcast) but the setup was not updated to match.

**Fix:** Add `await seedSecondMember(prisma)` to the `beforeEach` in `sse-notify.spec.ts`, after `seedBaseFixtures`. Verify the store is accessible to both users (the store's household must include both members, which `seedSecondMember` handles by connecting to the same household).

---

### [N2] — `createdAt` in item sync document but not in RxDB item schema
**Severity:** 🟡 MEDIUM
**File:** `apps/web/src/core/rxdb/schema.ts`, `apps/server/src/sync/collections/item-sync.ts`
**Track:** A, B, E (cross-track)

**Problem:** The uncommitted changes add `createdAt` to `itemToSyncDoc()` (item-sync.ts:207) to fix the prior review's F6 (createdAt asymmetry between items and list-items). However, the RxDB `itemSchema` in `schema.ts` does not declare `createdAt` in its `properties` or `required` arrays. The `listItemSchema` correctly declares `createdAt`. This creates a contract divergence: the server sends `createdAt` in pull responses, but the client schema doesn't know about it. In dev mode with `wrappedValidateZSchemaStorage`, RxDB may accept the undeclared field (JSON Schema defaults `additionalProperties: true`), but it's untested and inconsistent. The field would be silently stored but not queryable.

**Fix:** Either:
1. Add `createdAt: { type: 'string', format: 'date-time' }` to `itemSchema.properties` and add `'createdAt'` to `itemSchema.required` (matching `listItemSchema`), OR
2. Remove `createdAt` from `itemToSyncDoc()` if items don't need it client-side, and document why `listItemSchema` has it but `itemSchema` doesn't.

Option 1 is recommended for consistency.

---

### [N3] — `assumedMasterState` not validated by collection-specific Zod schema
**Severity:** 🟡 MEDIUM
**File:** `apps/server/src/sync/dto/sync-push-rows.dto.ts`, `apps/server/src/sync/collections/item-sync.ts`, `apps/server/src/sync/collections/list-item-sync.ts`
**Track:** A, D

**Problem:** The outer `SyncPushRowSchema` validates `assumedMasterState` as `z.record(z.string(), z.unknown()).nullable().optional()` — a permissive shape. The collection-specific schemas (`SyncPushItemSchema`, `SyncPushListItemSchema`) only validate `newDocumentState`. The push handlers read `assumedMasterState.updatedAt` for the concurrency check via `new Date(assumedMasterState.updatedAt as string).getTime()`. If `updatedAt` is malformed (not a string, not a valid date), `new Date()` returns `Invalid Date`, `.getTime()` returns `NaN`, and `NaN !== actualAt` is `true`, so the push is rejected as CONCURRENT_EDIT. This is safe (the push is rejected) but the conflict reason is misleading — the client sees CONCURRENT_EDIT when the real issue is a malformed `assumedMasterState`. This is the prior review's F5, which was noted as "resolved by F1" but F1 only validates `newDocumentState`, not `assumedMasterState`.

**Fix:** Either:
1. Validate `assumedMasterState` with a lightweight schema (e.g., `z.object({ updatedAt: z.string().datetime() }).nullable().optional()`) in the outer `SyncPushRowSchema`, OR
2. Add a runtime guard: `if (typeof assumedMasterState?.updatedAt !== 'string' || isNaN(new Date(assumedMasterState.updatedAt).getTime())) { return withConflictReason(row, 'CONCURRENT_EDIT', ...); }` with a comment explaining the rejection.

Option 1 is cleaner and aligns with the "validate all API boundaries" principle.

---

### [N4] — Web conflict handling is `console.warn` only — no user-facing feedback
**Severity:** 🟡 MEDIUM
**File:** `apps/web/src/core/rxdb/database.ts`
**Track:** C

**Problem:** The uncommitted change adds a `console.warn` for each conflict with `_conflict_reason` (database.ts:489-493). This partially addresses the prior review's F3 (HIGH: no web conflict handling). However, the ticket says "so callers can surface meaningful errors to users." The current implementation provides developer observability (console warning + diagnostic event) but no user-facing feedback. A user pushing to a COMPLETED list will see their local changes silently overwritten with only a console warning. The diagnostic event (`reportDiagnostic`) is fired but no UI component consumes it for conflict display.

**Fix:** This may be acceptable for GROCERUN-63's scope if user-facing conflict UI is a separate ticket. If so, add a `// TODO(GROCERUN-XX): surface conflict to user via toast/notification` comment and create a follow-up ticket. If user-facing feedback is in scope, add a toast notification for conflict reasons (at minimum for LIST_COMPLETED and MEMBERSHIP_REVOKED, which require user action).

---

### [N5] — Dead code: redundant `if (!listId || !itemId)` after Zod validation
**Severity:** 🟢 LOW
**File:** `apps/server/src/sync/collections/list-item-sync.ts:76`
**Track:** A, E

**Problem:** After `SyncPushListItemSchema.strict().parse()` validates `listId: z.string().min(1)` and `itemId: z.string().min(1)`, the check `if (!listId || !itemId)` can never be true. Zod's `.min(1)` rejects empty strings before this line executes. This is dead code that adds cognitive overhead.

**Fix:** Remove the `if (!listId || !itemId)` block. The Zod schema is the authoritative validation.

---

### [N6] — Inline `doc` type annotation duplicates Zod inferred type
**Severity:** 🟢 LOW
**File:** `apps/server/src/sync/collections/item-sync.ts:54`, `apps/server/src/sync/collections/list-item-sync.ts:65`
**Track:** E

**Problem:** Both push handlers declare `let doc: { id: string; name: string; ... }` with a verbose inline type annotation that manually duplicates the Zod schema's inferred type. If the schema changes (e.g., a field is added or made optional), this annotation must be manually updated in sync, creating a maintenance risk.

**Fix:** Use `z.infer<typeof SyncPushItemSchema>` (or `typeof SyncPushItemSchema._type`) instead of the inline annotation. This ensures the type stays in sync with the schema automatically.

---

### [N7] — Unused `ConflictReason` type import in both push handlers
**Severity:** 🟢 LOW
**File:** `apps/server/src/sync/collections/item-sync.ts:16`, `apps/server/src/sync/collections/list-item-sync.ts:16`
**Track:** D, E

**Problem:** Both files import `ConflictReason` from `../sync.types`, but neither uses it directly. Only `withConflictReason` is called, and the conflict reason string literals (`'DELETED'`, `'DUPLICATE'`, `'CONCURRENT_EDIT'`) are passed inline. The `ConflictReason` type import is unused.

**Fix:** Remove `ConflictReason` from the import list. If the string literals should be type-checked, use `as const` assertions or import the type and annotate the `withConflictReason` call: `withConflictReason(row, 'DUPLICATE' as ConflictReason, ...)`.

---

### [N8] — `as` cast without SAFETY comment in database.ts
**Severity:** 🟢 LOW
**File:** `apps/web/src/core/rxdb/database.ts:487`
**Track:** C, E

**Problem:** `const conflicts: WithDeleted<DocType>[] = rawConflicts as WithDeleted<DocType>[]` uses a type assertion without a `// SAFETY:` comment. Per coding standards, `as` casts should document why they're safe.

**Fix:** Add a SAFETY comment: `// SAFETY: Server response is trusted — our own API returns SyncDocument[] which is compatible with WithDeleted<DocType>[]`.

---

### [N9] — `_conflict_reason` not stripped before returning to RxDB
**Severity:** 🟢 LOW
**File:** `apps/web/src/core/rxdb/database.ts`
**Track:** C

**Problem:** The conflicts array returned to RxDB includes `_conflict_reason` (added by `withConflictReason()` on the server). RxDB will try to store this field. The RxDB schemas don't declare `_conflict_reason`. In dev mode with schema validation, this could fail if the validator is strict (though JSON Schema defaults `additionalProperties: true`). This is the prior review's F7, which remains unaddressed.

**Fix:** Strip `_conflict_reason` before returning to RxDB: `const { _conflict_reason, ...doc } = c; return doc;`. Or add `_conflict_reason` to the RxDB schemas as an optional field if it's useful client-side.

---

### [N10] — Whitespace inconsistency in listitem-push.spec.ts
**Severity:** 🟢 LOW
**File:** `apps/server/test/sync/listitem-push.spec.ts`
**Track:** E

**Problem:** The uncommitted diff introduces extra leading spaces on some `id:` lines in test fixtures, creating inconsistent indentation within the same object literal.

**Fix:** Fix the indentation to match surrounding lines.

---

## Section 3 — Priority Action Items

| # | Severity | Finding | Action | Effort |
|---|----------|---------|--------|--------|
| 1 | 🟠 HIGH | N1: Failing sse-notify test | Add `seedSecondMember(prisma)` to `beforeEach` in `sse-notify.spec.ts` | 5 min |
| 2 | 🟡 MEDIUM | N2: `createdAt` not in RxDB item schema | Add `createdAt` to `itemSchema.properties` and `required`, OR remove from `itemToSyncDoc` | 10 min |
| 3 | 🟡 MEDIUM | N3: `assumedMasterState` not Zod-validated | Add lightweight `updatedAt` validation to `SyncPushRowSchema` | 15 min |
| 4 | 🟡 MEDIUM | N4: No user-facing conflict feedback | Decide scope: add TODO + follow-up ticket, or implement toast | 5 min–2 hr |

---

## Section 4 — Test Gaps

| Finding | Missing test coverage |
|---------|----------------------|
| N1 (failing test) | The test itself is broken — fixing the setup restores coverage |
| N2 (createdAt divergence) | No test verifies that a pull response with `createdAt` is accepted by RxDB dev-mode validation |
| N3 (assumedMasterState) | No test for malformed `assumedMasterState.updatedAt` (e.g., `null`, `123`, `"not-a-date"`) — should verify the push is rejected, not silently accepted |
| N4 (web conflict handling) | No test verifies that `console.warn` is called with the correct `_conflict_reason` |
| Zod `.strict()` rejection | No test verifies that unknown fields in `newDocumentState` are rejected with 400 (e.g., `{ id: "x", name: "y", storeId: "s", updatedAt: "...", evilField: true }`) |
| Zod type rejection | No test verifies that wrong-typed fields are rejected (e.g., `isChecked: "not-a-boolean"`, `purchaseCount: -1`) |

---

## Section 5 — Prior Review Findings Resolution

| Prior ID | Severity | Description | Status |
|----------|----------|-------------|--------|
| F1 | 🔴 CRITICAL | Dead Zod schemas — never called | ✅ **Fixed** — `SyncPushItemSchema.strict().parse()` and `SyncPushListItemSchema.strict().parse()` now called in both push handlers |
| F2 | 🔴 CRITICAL | Soft-delete restore returns `[]` (ghost documents) | ✅ **Fixed** — soft-delete restore now returns canonical row as DUPLICATE conflict |
| F3 | 🟠 HIGH | No web conflict handling | ⚠️ **Partially addressed** — `console.warn` added but no user-facing feedback (N4) |
| F4 | 🟡 MEDIUM | No `_conflict_reason` test assertions | ✅ **Fixed** — tests now assert `_conflict_reason` values |
| F5 | 🟡 MEDIUM | Malformed date → misleading CONCURRENT_EDIT | ❌ **Not fixed** — `assumedMasterState` still not validated (N3) |
| F6 | 🟢 LOW | `createdAt` asymmetry (items vs list-items) | ⚠️ **Partially addressed** — `createdAt` added to `itemToSyncDoc` but RxDB schema not updated (N2) |
| F7 | 🟢 LOW | `_conflict_reason` in RxDB documents | ❌ **Not addressed** — field not stripped before RxDB storage (N9) |

---

## Section 6 — Positive Notes

- **Zod `.strict()` enforcement** is the correct approach for rejecting unknown fields. The `.strict().parse()` pattern in both push handlers is clean and idiomatic.
- **ZodError → BadRequestException** mapping with structured error info (`{ statusCode, code, message, issues }`) provides good API ergonomics for debugging validation failures.
- **Soft-delete restore as DUPLICATE conflict** is the correct fix for F2. Returning the canonical row tells RxDB to replace the client's local document, preventing ghost documents.
- **Server-authoritative timestamps** — all writes use `new Date()` for `updatedAt`, and `createdAt` relies on Prisma `@default(now())`. No client-supplied timestamps reach the database.
- **Typed conflict reasons** via `withConflictReason()` and the `ConflictReason` union type provide a clean, extensible conflict taxonomy.
- **Test assertions for `_conflict_reason`** (F4 fix) ensure that conflict reasons are contract-tested, not just conflict presence.
- **Auth guard coverage** is complete — `SyncController` has class-level `@UseGuards(AuthGuard)`, and `verifyStoreAccess` is called before every write.
- **Monorepo boundaries** are respected — shared DTOs live in `apps/_shared/dtos/`, no cross-app imports.