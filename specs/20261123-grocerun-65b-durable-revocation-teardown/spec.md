# GROCERUN-65B: Durable Revocation Teardown

> **Status:** Draft (ungrilled — run `.opencode/skills/refine-spec/SKILL.md` before planning)  
> **Source:** [`specs/BACKLOG.md`](../BACKLOG.md) (`GROCERUN-65B`), unblocked by `GROCERUN-62` and `GROCERUN-69`

## Context

When a user leaves a household or is removed by the owner while holding local RxDB state (including queued offline edits), selective local `doc.remove()` calls on push-enabled collections (`item`, `listItem`) can replicate as unintended server-side soft-deletes, and `403` sync pull responses do not trigger a durable database reset.

## Scope

- Replace selective local household subtree deletion (`removeHouseholdSubtreeFromLocalDb`) with a full local RxDB teardown → destroy → reinitialise → re-pull lifecycle whenever authorization scope shrinks (`HOUSEHOLD_REMOVED` SSE, leaving/deleting a household, or `403` on sync pull).
- Discard queued offline writes belonging to the revoked scope instead of pushing deletes to the server.
- Ensure all active RxDB replications are cleanly `.cancel()`-ed before closing and removing the IndexedDB database.

## Out of scope

- Account-scoped DB naming (`GROCERUN-62`, done) and orphaned IndexedDB garbage collection across prior accounts.
- Reworking SSE watchdog / hidden-tab polling (`GROCERUN-48`) or server sync policy consolidation (`GROCERUN-71`).

## Affected areas (initial guess — verified in Step 2)

- `apps/web/src/core/rxdb/` (`database.ts`, `household-cleanup.ts`)
- `apps/web/src/features/households/hooks/` (`useInvitations.ts`, `useHouseholds.ts`)

## Acceptance criteria

- **AC-001**: Given a user receives `HOUSEHOLD_REMOVED` via SSE, leaves a household, or deletes a household, when local cleanup runs, then queued offline `item`/`listItem` writes in that scope are discarded without emitting server deletes, and the local RxDB database tears down, destroys, reinitialises, and re-pulls authorized collections.
- **AC-002**: Given sync pull receives `403 Forbidden`, when handled, then a guarded durable database reset executes once without entering an infinite reset loop.
- **AC-003**: Given `resetRxDb()` executes, when tearing down sync infrastructure, then every active replication state's `.cancel()` settles before the database closes/removes.

## Edge cases

- **EC-001**: Persistent `403` responses after reset must be single-flight guarded so the client does not spin endlessly.
- **EC-002**: Offline queued deletes/edits from the revoked household must never survive DB destroy or push to remaining household members upon reconnect.

## Open questions

- Confirm exact UX feedback/navigation behaviour during a background `403` revocation reset during Step 1 grilling (`refine-spec`).
