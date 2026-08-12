# Reviews

Code review output from the `grocerun-deep-reviewer`. Named by date and branch.

## Active Reviews (Post-1.0)

| Date | Branch | Verdict | Summary |
|------|--------|---------|---------|
| 2026-08-12 | — | — | [Documentation staleness audit](2026-08-12_audit_documentation-staleness.md) |
| 2026-08-05 | `feat/grocerun-64-collaborative-shopping` | ✅ Approve with nits | Collaborative shopping — lock removed |
| 2026-08-05 | `feature/grocerun-69-auth-consolidation` | 🔁 Request changes | Auth facade — 3 CRITICAL findings |
| 2026-08-04 | `fix/sse-transport-overfetch` | 🔁 Request changes | SSE collection routing — 3 HIGH regressions |
| 2026-08-03 | `feat/grocerun-51-validated-config` | 🔁 Request changes | Validated config — needs Injectable ConfigService |

## Archived Reviews

Completed reviews from the migration era are in [`../archive/reviews/`](../archive/reviews/).

| Date | Branch/Topic | Summary |
|------|--------------|---------|
| 2026-06-22 | Lifecycle pillars rubric | Lifecycle rubric established |
| 2026-06-19 | GROCERUN-44 item comments | Feature review — item comments |
| 2026-06-13 | Whole codebase domain simplicity audit | Codebase-wide audit |
| 2026-06-12 | Codebase audit | 26-finding audit (all addressed in Phase 5c) |
| 2026-06-11 | Next.js to SPA refactor | Migration review |
| 2026-06-10 | Testing approach audit | Superseded by ADR 008 |
| 2026-06-10 | Domain model audit | 17 findings (all resolved in Phase 5b) |

## Naming Convention

`YYYY-MM-DD_review_branch-name.md`

## Relationship to Tickets

Reviews validate completed or in-progress branch work. They do not replace tests — they assess code quality, architectural alignment, and risk before merging.