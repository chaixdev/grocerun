# Shopping Lists and Local-First Execution Functional Requirements

Observable behaviours for shopping list creation, planning, collaborative shopping, trip completion, and offline-capable execution.

## GRO-FR-008: One Active List per Store

A store has at most one active (`PLANNING` or `SHOPPING`) list at a time.

**Acceptance criteria**

1. Given a store has no active list, when a household member creates a list, then a new list is created in `PLANNING` state.
2. Given a store already has an active `PLANNING` or `SHOPPING` list, when a member attempts to create another list for that store, then the existing active list is returned rather than creating a second active list.

**Source:** `apps/server/src/lists/lists.service.ts`, `apps/server/test/lists/state-machine.spec.ts`, `apps/e2e/tests/list-journey.spec.ts`

## GRO-FR-009: Planning Mode Item Edits

In `PLANNING` state, household members prepare a list by adding, adjusting, and removing items grouped by store section.

**Acceptance criteria**

1. Given a list in `PLANNING` or `SHOPPING` state, when a member adds an item, adjusts `quantity`/`unit`, or removes an item, then the change takes effect immediately in the UI and syncs across household members.
2. Given a user adds an item that already exists on the active list, when confirmed, then duplicate `ListItem` rows are prevented and the existing row is reconciled/restored.

**Source:** `apps/web/src/features/lists/hooks/useLists.ts`, `apps/server/src/lists/lists.service.ts`, `apps/server/test/lists/error-codes.spec.ts`

## GRO-FR-010: Collaborative Shopping Mode Lifecycle

Any household member can take an active list shopping, edit items collaboratively in store, cancel back to planning, or complete the trip.

**Acceptance criteria**

1. Given a `PLANNING` list, when a member starts shopping, then status becomes `SHOPPING` (`startShopping` is idempotent if already `SHOPPING`).
2. Given a `SHOPPING` list, when multiple household members check/uncheck items, adjust `purchasedQuantity`, or add/remove items simultaneously, then all members can edit without lock rejection and converge across devices.
3. Given a `SHOPPING` list, when a member cancels shopping, then status returns to `PLANNING` while preserving item checked state.

**Source:** `apps/server/src/lists/lists.service.ts`, `apps/server/test/lists/state-machine.spec.ts`, `apps/e2e/tests/shopping-journey.spec.ts`, [`shopping-list-state-machine.md`](../technical-design/shopping-list-state-machine.md)

## GRO-FR-011: Trip Completion and Immutability

Completing a trip records item purchase stats and freezes the completed list against further edits.

**Acceptance criteria**

1. Given a `PLANNING` or `SHOPPING` list, when a member completes the trip, then the list transitions to `COMPLETED`, each checked item increments its catalog `Item.purchaseCount` and updates `lastPurchased` atomically, and repeating completion is idempotent.
2. Given a `COMPLETED` list, when any user attempts to mutate the list or a queued `ListItem` edit reaches the server, then the server returns `400` with `code: 'LIST_COMPLETED'` and the outbox drops the edit with a rejection toast.

**Source:** `apps/server/src/lists/lists.service.ts`, `apps/server/test/lists/error-codes.spec.ts`, `apps/server/test/lists/state-machine.spec.ts`

## GRO-FR-012: Offline Local-First Edits and Account Isolation

Shopping-mode item edits work locally without connectivity and never leak between authenticated accounts on a shared browser.

**Acceptance criteria**

1. Given an authenticated user has synced a store and list locally, when connectivity drops during shopping, then item check-offs, quantity changes, additions, and removals persist locally in IndexedDB and sync automatically once connectivity returns.
2. Given User A signs out and User B signs in on the same browser, when the app initializes for User B, then User A's local IndexedDB database is torn down/isolated and User B sees only User B's household data.

**Source:** `apps/web/src/core/query/persister.ts`, `apps/web/src/core/outbox/outbox-engine.ts`, `apps/e2e/tests/account-switch.spec.ts`, `apps/e2e/tests/offline-outbox.spec.ts`, [`offline-persistence.md`](../technical-design/offline-persistence.md)
