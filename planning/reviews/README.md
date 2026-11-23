# Reviews

Code review output from the `grocerun-deep-reviewer`. Named by date and branch.

## Active Reviews (Post-1.0)

| Date | Branch | Verdict | Resolution / Status | Summary |
|------|--------|---------|---------------------|---------|
| 2026-08-12 | — | — | In progress | [Documentation staleness audit](2026-08-12_audit_documentation-staleness.md) |
| 2026-08-06 | `feature/grocerun-63-validated-sync` | 🔁 Request changes | ✅ Resolved & merged to `main` | [GROCERUN-63 validated sync](2026-08-06_review_grocerun-63-validated-sync.md) |
| 2026-08-05 | `feat/grocerun-64-collaborative-shopping` | ✅ Approve with nits | ✅ Merged to `main` | [Collaborative shopping — lock removed](2026-08-05_review_feat-grocerun-64-collaborative-shopping.md) |
| 2026-08-05 | `feature/grocerun-69-auth-consolidation` | 🔁 Request changes | ✅ Resolved & merged to `main` | [Auth facade — CRITICAL findings resolved](2026-08-05_review_feature-grocerun-69-auth-consolidation.md) |
| 2026-08-04 | `fix/sse-transport-overfetch` | 🔁 Request changes | ✅ Fixes & tests landed on `main` (`GROCERUN-61`) | [SSE collection routing & hardening](2026-08-04_review_fix-sse-transport-overfetch.md) |
| 2026-08-03 | `feat/grocerun-51-validated-config` | 🔁 Request changes | ✅ Merged (`config.spec.ts` + ADR 010 added; `STORAGE_LOCAL_FS_PATH` conditional rule deferred to `GROCERUN-53`) | [Validated config module](2026-08-03_review_feat-grocerun-51-validated-config.md) |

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