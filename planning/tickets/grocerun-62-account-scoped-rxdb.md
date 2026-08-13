# Ticket: GROCERUN-62 — Isolate RxDB data by authenticated account

**Status:** planned
**Source:** Plane ticket `GROCERUN-62`, playbook `architecture-simplification-implementation-path.md`, destroy-on-shrink contract in `wiki/technical-design/rxdb-sync-protocol.md § Database Lifecycle`

## Outcome

A browser profile that signs in as account A, then account B, never renders A's
cached lists, stores, checkpoints, or queued writes after B's first sync. Each
account gets its own RxDB database; switching accounts tears the old one down and
builds the new one from scratch.

## Scope

- Name the RxDB database by authenticated account identity (`grocerun-{accountKey}-v9`)
  instead of the fixed `grocerun-v9`.
- Make `getRxDb()` and `resetRxDb()` account-aware: compute the current account key,
  derive the database name, and detect a change in scope.
- Define and implement the teardown-on-switch sequence (close old DB → discard → open new DB).
- Record explicit semantics for pending unsynced writes before a destructive reset.
- Add a browser test covering two sequential accounts in one browser profile.

## Non-Goals

- **Replacing `removeHouseholdSubtreeFromLocalDb` call sites** — leave-household and
  `HOUSEHOLD_REMOVED` SSE rewiring is GROCERUN-65B (durable revocation teardown). 62
  only makes the whole-scope reset account-aware; 65B applies it to the revocation paths.
- Orphaned-account database cleanup (deleting A's IndexedDB when A is no longer used).
  A's database is simply never opened by B. Storage hygiene is a follow-up, tracked for
  GROCERUN-66 reconciliation.
- No generation counter or server-side reset signal (explicitly ruled out — see Context).
- No change to which collections push/pull, or to the server sync contract.

## Acceptance Criteria

- [ ] `getRxDb()` opens `grocerun-{accountKey}-v9`; two different account keys map to
      two different database names.
- [ ] When the account key changes (without a page reload), the previously opened
      database is closed and a new one is opened for the new key; no stale `dbPromise`
      is returned.
- [ ] `resetRxDb()` removes the account-scoped database for the *current* account and
      re-initialises cleanly.
- [ ] Logout/invalidation continues to tear down SSE + replications (preserved from
      GROCERUN-69), and pending writes are handled per the recorded semantics (see
      "Pending-write semantics" below).
- [ ] A Playwright test signs in as account A, verifies A's data renders, signs in as
      account B in the same browser context, and verifies none of A's data renders
      before or after B's first sync.
- [ ] No data from the previous account can render after the new account's first sync.

## Context

- **Destroy-on-shrink contract** (`rxdb-sync-protocol.md § 691-721`): on any authorization
  scope shrink, the whole database is destroyed and re-pulled; queued offline writes from
  the old scope are discarded. Full destroy is chosen over per-collection teardown because
  per-collection teardown would need to know which collections belong to the revoked
  household — a circular dependency on the data being torn down.
- **No reset generation counter** — decided 2026-08-13. Per-account database naming makes
  each scope independent, so a generation counter adds nothing. The server already enforces
  access per-request (401/403 at pull/push).
- **`getAccountKey()` already exists** (`apps/web/src/core/auth/session.ts:150`), returns the
  OIDC `sub` claim (or the test-token `sub`), and is currently unused. It was added explicitly
  for this ticket.
- **Account change today** triggers a full page reload (`apps/web/src/core/auth/use-auth.ts:70-77`),
  which naturally resets the module-level singleton. Account-scoped naming is still required
  because IndexedDB persists across reloads — the reload alone does not prevent the new
  account from re-opening the same `grocerun-v9` database.

## Approach

### 1. Account-scoped database name

Replace the fixed constant:

```ts
const RXDB_NAME = 'grocerun-v9'
```

with a pure helper (in `database.ts`):

```ts
function accountScopedDbName(accountKey: string): string {
  return `grocerun-${accountKey}-v9`
}
```

`accountKey` is the OIDC `sub` claim — an opaque, URL-safe identifier. If a provider ever
emits path-hostile characters, encode/hash at this one helper; do not spread that concern
to callers.

### 2. Account-aware singleton

`getRxDb()` currently caches `dbPromise` against a single name. Introduce a module-level
`currentDbName` and have `getRxDb()`:

1. Read `accountKey = getAccountKey()`. If null (unauthenticated), throw a clear error —
   all callers run behind `requireAuth` or in authenticated hooks, so null is a bug.
2. Derive `name = accountScopedDbName(accountKey)`.
3. If `dbPromise` is set for a *different* name, tear it down (close + discard) before
   opening the new one. This is the defensive no-reload switch path; the primary path is
   still the page reload from `use-auth.ts`.
4. Open with `initDatabase(name)` and cache the promise keyed to `name`.

`resetRxDb()` computes the current name the same way and passes it to
`removeRxDatabase(name, getStorage())`, so it always destroys the *current* account's
database.

`initDatabase()` gains a `name` parameter; `createRxDatabase({ name, ... })` uses it.
The migration strategy, collection schemas, and replication wiring are unchanged.

### 3. Pending-write semantics (locked)

| Trigger | Pending-write treatment | Already handled? |
|---------|-------------------------|------------------|
| Same-account user logout | Best-effort flush (`awaitInSync`), then teardown | ✅ GROCERUN-69 `onSessionChange('logout')` |
| Session invalidation (401) | Discard immediately, no flush | ✅ GROCERUN-69 `onSessionChange('invalidated')` |
| Account switch (reload or detected) | Discard — old writes must not reach a different account; server rejects them anyway (401/403) | Implemented in this ticket via teardown-before-reopen |

The destroy-on-shrink contract already dictates "discard" for scope shrink; this ticket
makes that explicit in code rather than leaving it implicit in the reload path.

### 4. Browser test

New `apps/e2e/tests/account-switch.spec.ts` mirroring the existing test-token pattern
(`sessionStorage.setItem('__grocerun_test_token__', token)` in `shopping-journey.spec.ts:66-68`).
The fixture helper already produces a `secondUser.token`. The test:

1. Seeds A's fixtures, sets A's token, loads `/stores`, asserts A's store renders.
2. Clears sessionStorage, sets B's token, reloads in the same context.
3. Asserts A's store does NOT render, and B's data (or empty state) does.

This directly exercises the acceptance criterion. If B's seed data exists, assert B's data;
otherwise assert the empty state — the key assertion is the *absence* of A's rows.

## Affected Areas

| File | Change |
|------|--------|
| `apps/web/src/core/rxdb/database.ts` | `RXDB_NAME` → `accountScopedDbName()`; `getRxDb()`/`resetRxDb()`/`initDatabase()` account-aware; teardown-on-switch |
| `apps/web/src/core/auth/session.ts` | `getAccountKey()` — no change expected; verify null-handling contract |
| `apps/web/src/core/rxdb/index.ts` | No change (re-exports `getRxDb`/`resetRxDb`) |
| `apps/e2e/tests/account-switch.spec.ts` | New browser test |
| `apps/web/src/core/rxdb/__tests__/` (new) | Optional unit test for name derivation + switch detection |

Callers of `getRxDb()`/`resetRxDb()` (`useRxMutation.ts`, `useRxQuery.ts`, `data-access.ts`,
`useAddItem.ts`, `useLists.ts`, `useHouseholds.ts`, `lists.tsx`, `stores.tsx`,
`error-boundary.tsx`, `settings-form.tsx`, `household-cleanup.ts`) are unaffected — the
public API signatures do not change.

## Preserved Behaviors

- SSE + replication teardown on logout/invalidation (`teardownSyncInfrastructure()`).
- `resyncAll()` + `startPeriodicResync()` after init, so a fresh account DB is populated
  before the first hook query.
- Dev-mode `ignoreDuplicate` and `wrappedValidateZSchemaStorage` behavior.
- The `listSchema` migration strategy (v0 → v1 strips `assignedTo`).

## Verification

- **Unit (web):** name derivation maps distinct keys to distinct names; switch detection
  closes the old promise and returns a new DB.
- **Integration (server):** unchanged — 153 tests must stay green (no server changes).
- **Browser (e2e):** `account-switch.spec.ts` proves A's data never renders for B.
- **Manual:** two-account sign-in in one profile; confirm IndexedDB shows two databases
  (`grocerun-{subA}-v9` and `grocerun-{subB}-v9`) and only the active one is open.
- **Security scan:** mandatory per playbook (`aikido` skill) — code changes to persistence/
  auth lifecycle.

## Open Questions / Follow-Ups

- **Orphaned-database cleanup** (deleting abandoned account databases from IndexedDB) is
  deferred; note it for GROCERUN-66 documentation reconciliation or a dedicated follow-up.
- **`removeHouseholdSubtreeFromLocalDb` replacement** — confirmed out of 62, owned by 65B.
- **Null-accountKey behavior** — throw in `getRxDb()` (current plan) vs. return an empty
  unauthenticated DB. Leaning throw; confirm at implementation if a caller path turns out
  to run pre-auth.
