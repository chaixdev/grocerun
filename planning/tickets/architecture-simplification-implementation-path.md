# Architecture Simplification Implementation Path

**Status:** planned execution playbook  
**Priority:** first programme of work  
**Source:** [Canonical Backlog](BACKLOG.md), architecture and complexity audits, and `GROCERUN-48`, `GROCERUN-62`–`73` (the earlier dependency-overview snapshot is retired to git history)  
**Last reviewed:** 2026-11-23

## Progress

| # | Ticket | Status | Completed | Notes |
|---|--------|--------|-----------|-------|
| 1 | GROCERUN-64 | Done | 2026-08-05 | Collaborative shopping; review: ✅ Approve with nits |
| 2 | GROCERUN-68 | Done | 2026-08-05 | Offline window policy in ADR 007 Refinements; GROCERUN-63/62/60 updated |
| 3 | GROCERUN-69 | Done | 2026-08-12 | Auth/session facade; review fixes applied (F3 SAFETY comments, F5 JWT dedup, F16 stores nav) |
| 4 | GROCERUN-65A | Done | 2026-08-06 | Revocation contract — destroy-on-shrink rule documented in rxdb-sync-protocol.md § Database Lifecycle. No code changes. |
| 5 | GROCERUN-63 | Done | 2026-08-13 | Validated sync — Zod validation, server-authoritative timestamps, typed conflict reasons, toast for LIST_COMPLETED/MEMBERSHIP_REVOKED. All review findings resolved. |
| 6 | GROCERUN-62 | Done | 2026-08-20 | Account-scoped RxDB — per-account database naming, teardown-on-switch, e2e isolation test green |
| 7 | GROCERUN-65B | Ready | — | Durable revocation teardown — unblocked by GROCERUN-62 |

## Purpose

This document defines how a user or coding agent should execute the architecture-simplification backlog. It is an ordering and handoff guide, complementing the individual ticket specs in [`BACKLOG.md`](BACKLOG.md) and `planning/tickets/`.

The programme should leave Grocerun with:

- collaborative active shopping without an exclusive shopper lock;
- explicit and validated sync contracts under server authority;
- account-scoped browser data and durable revocation handling;
- one write ingress for local-first shopping changes;
- one convergence path for shared UI-visible state;
- replication-safe trip completion;
- a smaller, account-owned SSE lifecycle;
- composed evidence that the simplified system works offline and across users.

## Governing Architecture

The accepted direction remains:

```text
Server-first application management
+
Local-first active shopping writes
+
RxDB pull as the only ingress for shared UI-visible state
```

Preserve these boundaries throughout the programme:

- RxDB local writes and offline queueing remain for `item` and `listItem` shopping operations.
- Households, membership, stores, sections, list lifecycle commands, and trip completion remain server-authoritative REST operations.
- Soft-delete tombstones remain part of normal replication convergence.
- Server time and canonical server state determine ordering and conflicts.
- Explicit per-collection replication remains preferable to a generic frontend sync factory.
- Do not build a sync DSL, repository layer, CRDT system, distributed event bus, or broader local-first write surface.

### Relationship to the pre-1.0 Phase 5 plan

The pre-1.0 Phase 5 simplification plan (retired after `1.0.0`, preserved in git history) established the narrow local-first scope, but it contains decisions that this programme intentionally revisits: exclusive shopping-lock enforcement, client-influenced timestamp behavior, selective local cleanup, duplicate REST mutation paths, and manual/SSE recovery layering. Use this playbook and [`BACKLOG.md`](BACKLOG.md) for current implementation order. `GROCERUN-66` will reconcile canonical documentation after the new behavior is accepted.

## How to Use This Plan

### Ticket state discipline

Do not refine or move the whole programme to Ready/Active at once.

1. Keep downstream work in [`BACKLOG.md`](BACKLOG.md) until its entry gate is satisfied.
2. Refine the next ticket into an implementation-ready design in `planning/tickets/<ticket>.md`.
3. Mark it Ready only after scope, acceptance criteria, tests, and dependencies are explicit.
4. Mark it In Progress when implementation begins.
5. Mark it Done (and remove completed ticket files from HEAD once merged; git history preserves them) only after verification and acceptance, not merely after code is written.

`GROCERUN-65` is the exception: it has an early contract stage (`65A`, Done) and a later implementation stage (`65B`, Ready in [`grocerun-65b-durable-revocation-teardown.md`](grocerun-65b-durable-revocation-teardown.md)).

### Required workflow for every ticket

Before implementation:

1. Read the ticket spec in `planning/tickets/` / [`BACKLOG.md`](BACKLOG.md) and confirm every entry gate below.
2. Read `planning/tickets/PROJECT-STATUS.md`, this playbook, relevant ADRs, rules, and technical designs.
3. Inspect the current code rather than assuming older planning documents still match it.
4. Record the implementation outline, affected areas, test strategy, documentation impact, and open decisions in the ticket file.
5. If the ticket changes accepted architecture, identify the ADR or technical design that must later be superseded under `GROCERUN-66`.

During implementation:

1. Keep the change bounded to the ticket's authority boundary.
2. Update implementation notes, deviations, gotchas, tests, and follow-ups as they are discovered.
3. Add the lowest-level useful tests within the ticket; do not defer ordinary correctness testing to `GROCERUN-67`.
4. Run relevant unit, server integration, web, and E2E checks.
5. Review high-risk sync, auth, persistence, and lifecycle changes before acceptance.

At handoff:

1. Confirm the ticket's exit gate below.
2. Update the ticket doc and [`BACKLOG.md`](BACKLOG.md) with the implemented contract and any deviation.
3. Record documentation debt for `GROCERUN-66`.
4. Mark the ticket Done (and remove completed ticket files from HEAD once merged; git history preserves them) only after its tests pass and no downstream assumption remains ambiguous.
5. Re-evaluate the next ticket against the implementation just delivered.

## Corrected Programme Graph

The execution graph is:

```mermaid
graph TD
    T64["64 Collaborative shopping"]
    T68["68 Offline window and rebase policy"]
    T69["69 Auth and session facade"]
    T65A["65A Revocation contract"]
    T63["63 Server ordered sync"]
    T62["62 Account scoped RxDB"]
    T65B["65B Durable revocation teardown"]
    T71["71 Sync collection policy"]
    T70["70 Remove duplicate REST writes"]
    T72["72 REST to RxDB convergence"]
    T48["48 Simplified SSE"]
    T73["73 Replication safe completion"]
    T67["67 Cross system acceptance"]
    T66["66 Documentation reconciliation"]

    T64 --> T63
    T68 --> T63
    T64 --> T69
    T68 --> T65A
    T69 --> T62
    T65A --> T62
    T62 --> T65B
    T63 --> T71
    T71 --> T70
    T71 --> T72
    T69 --> T48
    T62 --> T48
    T65B --> T48
    T63 --> T48
    T71 --> T48
    T64 --> T73
    T68 --> T73
    T63 --> T73
    T70 --> T73
    T72 --> T73
    T48 --> T67
    T62 --> T67
    T63 --> T67
    T64 --> T67
    T65B --> T67
    T68 --> T67
    T69 --> T67
    T70 --> T67
    T71 --> T67
    T72 --> T67
    T73 --> T67
    T67 --> T66
```

`65A` and `65B` are two stages of `GROCERUN-65` (tracked in `BACKLOG.md` and `grocerun-65b-durable-revocation-teardown.md`).

## Serial Order for One User or Agent

When one person or agent is executing the programme, use this order:

1. `GROCERUN-64` — replace exclusive shopping ownership with collaborative shopping.
2. `GROCERUN-68` — finalize the offline-window and forced-rebase policy against the collaborative model.
3. `GROCERUN-69` — consolidate application auth and session consumption.
4. `GROCERUN-65A` — define the durable revocation contract; leave ticket 65 open.
5. `GROCERUN-63` — validate sync inputs and establish server-owned ordering.
6. `GROCERUN-62` — isolate RxDB and replication by authenticated account.
7. `GROCERUN-65B` — finish durable revocation using the account-scoped database lifecycle; close ticket 65.
8. `GROCERUN-71` — consolidate and enforce server sync collection policy.
9. `GROCERUN-70` — remove duplicate REST shopping-item mutation paths.
10. `GROCERUN-72` — standardize REST-to-RxDB convergence and remove direct/fallback authorities.
11. `GROCERUN-73` — make trip completion replication-safe.
12. `GROCERUN-48` — simplify SSE around the settled account and collection contracts.
13. `GROCERUN-67` — complete the cross-system local-first and multi-user acceptance matrix.
14. `GROCERUN-66` — reconcile all architecture documentation with the accepted implementation.

`GROCERUN-48` and `GROCERUN-73` do not depend on one another. Their serial order may be swapped after tickets 62, 65, 69–72 are complete. The order above prioritizes functional completion correctness before transport cleanup.

## Parallel Execution Plan

Parallel work is permitted only where the authority boundaries and files do not overlap.

### Wave 1 — Product semantics, policy, and identity

Run these lanes concurrently:

- **Lane A:** `GROCERUN-64`, then finalize `GROCERUN-68`.
- **Lane B:** `GROCERUN-69` after the decision to remove lock ownership is confirmed.
- **Lane C:** `GROCERUN-65A` threat model and revocation contract.
- **Test lane:** draft `GROCERUN-67` scenarios only; do not postpone ticket-level tests.

**Wave 1 stop condition:** do not implement final conflict handling, rebase behavior, or lifecycle recovery until tickets 64 and 68 agree on collaborative and offline outcomes.

### Wave 2 — Protocol and account isolation

After the Wave 1 decision gate:

- Implement `GROCERUN-63`.
- Implement `GROCERUN-62` after the `GROCERUN-69` facade and `GROCERUN-65A` contract are stable.
- Implement server-side portions of `GROCERUN-65` that do not depend on browser teardown.
- Finish `GROCERUN-65B` only after `GROCERUN-62` supplies the scoped teardown lifecycle.

`GROCERUN-63` and `GROCERUN-62` may proceed in parallel if separate owners avoid shared replication-bootstrap edits.

**Wave 2 stop condition:** do not cut over collection write paths until sync ordering, boundary validation, account switching, logout, and reload isolation tests pass.

### Wave 3 — Collection policy and path reduction

1. Complete `GROCERUN-71` after `GROCERUN-63`.
2. Run `GROCERUN-70` and `GROCERUN-72` in parallel only if their server and web ownership is clearly divided.
3. Run `GROCERUN-48` in parallel after tickets 62, 65, 69, and 71 are stable.

**Wave 3 stop condition:** every mutation and collection must have one declared authority and unsupported pushes must fail explicitly. Do not proceed if a screen still mixes REST state with RxDB state.

### Wave 4 — Lifecycle correctness

Implement `GROCERUN-73` only after tickets 64, 68, 63, 70, and 72 are Done.

**Wave 4 stop condition:** completion must be safe with pending, concurrent, rejected, timed-out, and offline writes. Failure must leave the list active and recoverable.

### Wave 5 — Programme acceptance and documentation

1. Finish `GROCERUN-67` after every implementation ticket is Done.
2. Fix failures in the owning implementation ticket rather than weakening acceptance scenarios.
3. Execute `GROCERUN-66` only after behavior is frozen and the acceptance matrix is green.

## Ticket Entry and Exit Gates

### GROCERUN-64 — Collaborative shopping

**Entry:** none; this is the first product/architecture decision.

**Must establish:**

- any authorized household member may edit `PLANNING` and `SHOPPING` lists;
- `COMPLETED` remains immutable;
- exclusive `assignedTo` ownership and lock-holder UI are removed;
- start, cancel, and completion remain server-authoritative lifecycle commands;
- same-row concurrent writes use the agreed server-wins behavior.

**Exit:** schema, server, sync, UI, and tests no longer depend on exclusive ownership. Two household members can edit an active list and converge.

### GROCERUN-68 — Offline window and forced rebase

**Entry:** draft alongside ticket 64; finalize only after collaborative semantics are accepted.

**Must establish explicit outcomes for:**

- queued writes after concurrent edits;
- edits after list completion or deletion;
- membership revocation;
- logout and account switching;
- tombstone-retention expiry;
- stale checkpoints and forced local reset/rebase.

Each case must say whether writes are accepted, rebased, rejected, discarded, or surfaced to the user.

**Exit:** the policy is testable and downstream tickets need no guesswork about stale-client behavior.

### GROCERUN-69 — Auth and session facade

**Entry:** lock-ownership removal confirmed by ticket 64.

**Must establish:** one application facade for current account identity, stable account key, token retrieval, one-refresh retry, logout, invalidation, and account-change notification.

**Exit:** REST, RxDB replication, SSE, route guards, and UI consumers no longer independently reach into OIDC or token-cache internals.

### GROCERUN-65 — Durable revocation

**Stage A entry:** ticket 68 has defined revocation/rebase semantics.

**Stage A output:** define the server authority, account generation/reset signal, queued-write treatment, and the exact guarantee: revocation cannot erase an offline device remotely, but old data and writes must be invalidated before further authenticated use.

**Stage B entry:** tickets 69 and 62 provide account identity and scoped database teardown.

**Exit:** logout, account switch, membership revocation, and token rejection stop replication/SSE and prevent old data or queued writes from crossing identities across reload and offline startup.

### GROCERUN-63 — Validated, server-ordered sync

**Entry:** tickets 64 and 68 are accepted.

**Must establish:**

- Zod validation for pull, push, collection names, checkpoints, and rows;
- server-owned timestamps/order/checkpoints;
- deterministic pagination without gaps for equal or concurrent timestamps;
- canonical-parent authorization rather than client-parent trust;
- idempotent accepted writes and protocol-safe conflict responses;
- synthetic tombstones only where no accessible canonical master exists.

**Exit:** future/backdated clocks, equal timestamps, duplicates, restores, stale masters, and invalid payloads have passing integration tests.

### GROCERUN-62 — Account-scoped RxDB isolation

**Entry:** ticket 69's account facade is stable and ticket 65A defines revocation behavior.

**Must establish:** database and replication identity include an immutable account key and reset generation; switching account closes all old streams and replication before opening the new scope.

**Exit:** account A cannot expose rows, blobs, checkpoints, or queued writes to account B across logout, login, reload, or offline startup.

### GROCERUN-71 — Server sync collection policy

**Entry:** ticket 63 is Done; ticket 64/68 decisions are reflected in the protocol.

**Must establish:** one explicit, enforced matrix for each collection covering pull, push, REST authority, offline capability, invalidations, side effects, tombstones, and retention.

**Exit:** every mutation call site is classified and unsupported pushes are rejected rather than silently succeeding.

### GROCERUN-70 — Remove duplicate REST shopping-item mutations

**Entry:** tickets 63, 64, and 71 are Done.

**Must establish:** active-shopping `item`/`listItem` writes have one ingress: local RxDB write followed by sync push.

**Exit:** duplicate REST routes, service methods, hooks, test fixtures, and optimistic REST fallbacks are removed or migrated; offline shopping behavior remains green.

### GROCERUN-72 — REST-to-RxDB convergence

**Entry:** tickets 63 and 71 are Done.

**Must establish:** server-first REST commands broadcast precise collection effects; clients pull those effects into RxDB; no REST response directly patches shared RxDB state; RxDB-backed screens do not render a second REST authority.

**Exit:** REST commands converge under healthy SSE and bounded degraded recovery, and screens show explicit syncing/not-found states instead of non-reactive fallback data.

### GROCERUN-73 — Replication-safe completion

**Entry:** tickets 64, 68, 63, 70, and 72 are Done.

**Must establish:** completion blocks new edits, flushes debounced writes, waits for replication or fails explicitly, executes transactionally on fresh server state, and is idempotent/conflict-safe.

**Exit:** pending, concurrent, offline, timeout, duplicate-submit, and rejected-write tests prove that successful completion includes all accepted changes and failed completion leaves a safely active list.

### GROCERUN-48 — Simplified SSE

**Entry:** tickets 69, 62, 65, 63, and 71 are stable.

**Must establish:** one account-owned EventSource lifecycle; native reconnect rather than competing watchdog/reconnect loops; pull on open and foreground; refreshed credentials recreate the stream; logout/account switch tears it down; targeted events use the collection policy.

**Exit:** no overlapping reconnect/watchdog/fallback timers exist, and tests cover refresh, disconnect, missed event, foreground recovery, logout, and account switch.

### GROCERUN-67 — Cross-system acceptance

**Entry:** scenario design begins in Wave 1; closure requires tickets 48, 62, 63, 64, 65, and 68–73 to be Done.

**Must prove:**

- two-user collaborative shopping and same-row convergence;
- offline edits and forced rebase;
- future/backdated clocks and checkpoint pagination;
- logout/account switching and offline revocation;
- duplicate additions and canonicalization;
- REST-command convergence;
- pending-write completion races;
- completed-list immutability;
- SSE loss, reconnection, and foreground recovery;
- same-account multiple tabs where supported.

**Exit:** the smallest useful server integration and browser suites are green in CI. This ticket is programme acceptance, not a substitute for tests in earlier tickets.

### GROCERUN-66 — Documentation reconciliation

**Entry:** ticket 67 is green and implementation behavior is frozen.

**Must update:** ADR 007 or its successor, RxDB sync protocol, SSE design, shopping lifecycle/state machine, auth/session rules, account isolation/revocation, offline limits, testing claims, user stories, and project status.

**Exit:** canonical and planning documentation describe the implemented authority, identity, ordering, conflict, lifecycle, and recovery model without contradictory migration-era claims.

## Shared-File Collision Map

Even when dependency gates allow parallel work, serialize edits to these hotspots:

| Hotspot | Tickets | Rule |
| --- | --- | --- |
| `apps/web/src/core/rxdb/database.ts` and replication bootstrap | 62, 65, 48, parts of 63/71 | One owner at a time; account lifecycle before SSE cleanup. |
| `apps/server/src/sync/**` | 63, 71, 64, 65 | Complete protocol semantics before policy consolidation. |
| `apps/server/src/lists/**` | 64, 70, 73 | Remove lock semantics before deleting duplicate writes; completion last. |
| list hooks and RxDB-backed list screens | 64, 70, 72, 73 | Establish one ingress before completion UX. |
| Prisma and RxDB schemas | 64, 62, 63 | Coordinate migrations and reset behavior explicitly. |

Do not resolve collisions by creating temporary duplicate abstractions. Sequence the work instead.

## Programme Stop/Go Gates

### Gate 1 — Decision GO

Proceed only when collaborative-shopping semantics, offline/rebase outcomes, and the revocation threat model are accepted.

### Gate 2 — Contract GO

Proceed only when validation, server ordering, pagination, conflict responses, auth facade, and account-switch isolation tests pass.

### Gate 3 — Policy GO

Proceed only when every collection and mutation has one declared authority and no unsupported push can silently succeed.

### Gate 4 — Cutover GO

Proceed only when duplicate writes are removed and REST commands demonstrably converge through RxDB under both healthy and unavailable SSE.

### Gate 5 — Lifecycle GO

Proceed only when completion is safe with pending, concurrent, rejected, offline, and timed-out writes.

### Gate 6 — Transport GO

Proceed only when stream ownership, credential refresh, teardown, reconnection, and foreground recovery follow the account lifecycle.

### Gate 7 — Release GO

Proceed to documentation and feature work only after `GROCERUN-67` is green and `GROCERUN-66` reconciles the accepted system.

## Common Ordering Failures to Avoid

- Do not finish ticket 65 before ticket 62; that would produce another temporary or globally destructive cleanup path.
- Do not implement ticket 63 before tickets 64 and 68; it would encode obsolete lock or timestamp behavior.
- Do not simplify SSE before account scope exists; reconnect timers or streams could survive an account switch.
- Do not remove manual/direct convergence paths before ticket 72 supplies the replacement.
- Do not implement completion before ticket 70 removes the second write channel.
- Do not treat ticket 71 as documentation only; collection capabilities must be enforced in code.
- Do not postpone all tests to ticket 67; each ticket owns its correctness tests.
- Do not allow ticket 66 to preserve contradictory legacy behavior merely because an older document described it.

## Completion Definition

The programme is complete only when:

- tickets 48, 62, 63, 64, 65, and 68–73 are Done;
- all programme acceptance scenarios in ticket 67 pass;
- ticket 66 has reconciled canonical documentation;
- there is one obvious local-first shopping write path;
- there is one obvious server-first command/convergence path;
- browser data and background work are account-scoped;
- exclusive shopping-lock behavior and its transitional code are gone;
- the next product ticket can be implemented without extending an ambiguous sync or identity contract.
