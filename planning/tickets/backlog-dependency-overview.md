# Backlog Dependency Overview

**Status:** planning snapshot  
**Source:** Plane Backlog review on 2026-08-04  
**Scope:** actionable, non-stale Backlog work items. Dependencies are recorded in ticket descriptions because native Plane dependency relations are unavailable on the current plan.

For the executable sequence, corrected gates, and ticket handoff procedure, see [Architecture Simplification Implementation Path](architecture-simplification-implementation-path.md). That playbook is authoritative for implementation ordering.

## Architecture Simplification Critical Path

```mermaid
graph TD
    T64["64 Collaborative shopping"] --> T63["63 Server ordered sync"] --> T71["71 Sync collection policy"]
    T68["68 Offline window and rebase policy"] --> T63
    T64 --> T69["69 Auth and session facade"]
    T68 --> T65A["65A Revocation contract"]
    T69 --> T62["62 Account scoped RxDB"]
    T65A --> T62
    T62 --> T65B["65B Durable revocation teardown"]
    T71 --> T70["70 Remove duplicate REST writes"]
    T71 --> T72["72 REST to RxDB convergence"]
    T69 --> T48["48 Simplified SSE"]
    T62 --> T48
    T65B --> T48
    T63 --> T48
    T71 --> T48
    T64 --> T73["73 Replication safe completion"]
    T68 --> T73
    T63 --> T73
    T70 --> T73
    T72 --> T73
    T48 --> T67["67 Acceptance"] --> T66["66 Documentation"]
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
```

`65A` and `65B` are stages within `GROCERUN-65`, not separate tickets.

### Recommended order

1. Decisions and foundations: `GROCERUN-64`, `GROCERUN-68`, `GROCERUN-65`.
2. Contracts: `GROCERUN-69`, `GROCERUN-63`.
3. Isolation and policy: `GROCERUN-62`, `GROCERUN-71`.
4. Remove duplicated paths: `GROCERUN-70`, `GROCERUN-72`.
5. Correct lifecycle races: `GROCERUN-73`.
6. Simplify transport: `GROCERUN-48`.
7. Prove the result: `GROCERUN-67`.
8. Reconcile final documentation: `GROCERUN-66`.

## Media and Item-Photo Branch

```text
51 Validated configuration [Done]
        │
        v
53 Durable local media storage
        │
        ├─────────────────────────────────────────────┐
        │                                             │
63 Sync contract ─> 71 Sync policy                    │
62 Account isolation                                  │
65 Durable revocation                                 ├─> 14 Item photos
68 Offline/rebase policy                              │
69 Auth facade ───────────────────────────────────────┘
```

- `GROCERUN-53` is ready to begin: its configuration prerequisite (`GROCERUN-51`) is Done.
- `GROCERUN-14` is not ready as a full feature. Its server-media portion follows `GROCERUN-53`; its Item-sync contract depends on `GROCERUN-63` and `GROCERUN-71`; its offline browser-blob work depends on `GROCERUN-62`, `GROCERUN-65`, `GROCERUN-68`, and `GROCERUN-69`.
- `GROCERUN-60` (tombstone cleanup) depends on the storage/retention design from `GROCERUN-53` and the offline-window policy in `GROCERUN-68`; it remains a design stub.

## Household and Notification Branch

```text
11 Household activity feed [Todo]
        ├─> 3 Sync-status UX
        ├─> 4 Guided-tour/wizard decision
        └─> 45 Ownership transfer

8 Leave own household [Done] ─> 45 Ownership transfer
```

- `GROCERUN-3` also requires RxDB replication-state hooks.
- `GROCERUN-45` is otherwise unblocked because `GROCERUN-8` is Done.
- `GROCERUN-4` needs a product decision: setup wizard versus guided tour.

## Independent Operations and Production-Readiness Work

These tickets have no recorded Backlog prerequisite and can be refined or executed in parallel:

- `GROCERUN-43` — Remove web explicit-`any` warnings
- `GROCERUN-50` — Structured logging and correlation IDs
- `GROCERUN-52` — Liveness/readiness probes
- `GROCERUN-55` — Graceful shutdown and OIDC timeout
- `GROCERUN-56` — CI standards/runbook (`GROCERUN-43` is related, not blocking)
- `GROCERUN-40` — Analyze and reduce Vite chunks
- `GROCERUN-42` — Investigate Prisma/Nest audit findings
- `GROCERUN-47` — SSE operations dashboard

`GROCERUN-57` (future PostgreSQL backup design) should remain dormant until PostgreSQL is an accepted deployment target. `GROCERUN-53` deliberately does not implement runtime database switching.

## Independent Product Backlog

These tickets have no recorded prerequisite, but most are too thin to move to Todo without refinement:

- `GROCERUN-13` — Per-household multi-store catalog
- `GROCERUN-15` — Barcode scanning
- `GROCERUN-16` — Recurring/staple items
- `GROCERUN-17` — Pantry pre-trip check
- `GROCERUN-18` — Fuzzy item search
- `GROCERUN-19` — List-creation filters
- `GROCERUN-21` — Buy again from history
- `GROCERUN-22` — Bulk list-item actions
- `GROCERUN-25` — Manual price entry
- `GROCERUN-26` — Trip detail/history
- `GROCERUN-27` — Prompt for off-list purchases
- `GROCERUN-28` — Shopping-history calendar
- `GROCERUN-29` — PWA camera/photo picker
- `GROCERUN-46` — First-login display-name picker

### Consolidation candidates

- `GROCERUN-10`, allowing non-shopping members to add active-list items, is likely subsumed by `GROCERUN-64` collaborative shopping.
- `GROCERUN-29` must be reconciled with `GROCERUN-14` before either camera/photo implementation begins.

## Deferred, Stale, or Contradictory Tickets

| Ticket | Disposition |
| --- | --- |
| `GROCERUN-12` | Explicitly deferred notification work. |
| `GROCERUN-24` | Horizon-level receipt OCR. |
| `GROCERUN-30` | Likely stale: its E2E CI/nightly premise is already delivered. |
| `GROCERUN-34` | Lock-related work is superseded by `GROCERUN-64`; notification dependency remains unresolved. |
| `GROCERUN-59` | Requires a guest exclusive lock and contradicts the collaborative model in `GROCERUN-64`; redesign required. |
| `GROCERUN-4` | Partly deferred pending the wizard versus guided-tour decision. |
| `GROCERUN-60` | Actionable concern but not implementation-ready until its retention/cleanup design is defined. |

## Graph Health

- No explicit dependency cycles were found.
- Plane descriptions, rather than native relation objects, are the source of dependency truth.
- The main conflicts are `GROCERUN-64` versus the exclusive-lock assumptions in `GROCERUN-34` and `GROCERUN-59`, and `GROCERUN-14` versus the intentionally narrow storage scope of `GROCERUN-53`.
