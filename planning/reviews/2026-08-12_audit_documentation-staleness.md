# Documentation Audit: Staleness & Contradiction Report

**Date:** 2026-08-12
**Scope:** All planning docs, wiki ADRs, AGENTS.md, and root-level status files
**Method:** Exhaustive read of every file in `planning/`, cross-referenced against release notes, current code architecture, and the architecture-simplification programme

---

## Executive Summary

The documentation has **3 eras layered on top of each other** with no clear separation:

1. **Pre-1.0 migration era** (Dec 2025 – Jun 2026) — Phase 1–5 migration docs, Next.js-era references
2. **1.0.0 release era** (Jun 17, 2026) — Release notes, ADRs 008–010
3. **Post-1.0 architecture programme era** (Jul–Aug 2026) — GROCERUN-48/62–73 playbook, recent reviews

The result: 34 planning files with no clear done/active distinction, stale "current state" docs that contradict each other and the code, and 2 ADR numbering collisions.

**22 files need action** — 13 to archive, 1 to delete, 7 to update, 1 ADR numbering collision to fix.

---

## Category 1 — Stale "Current State" Docs (CONTRADICT CODE)

### 1.1 `planning/tickets/PROJECT-STATUS.md` — STALE (Jun 14)

**Severity:** HIGH — this is the declared source of truth in AGENTS.md

| Claims | Reality |
|---------|---------|
| "Phase 5 — In Progress" | Phase 5 is complete; 1.0.0 shipped Jun 17 |
| Version `1.0.0-rc.5` | Release notes say `1.0.0` |
| "npm run dev → Next.js on :3000" | App is Vite SPA, not Next.js |
| references `apps/web/next.config.mjs` | File deleted — Next.js removed |
| "React Query still serving config/admin data" | React Query fully replaced by RxDB |
| No mention of GROCERUN-64/69/51/61 | 4 post-1.0 features implemented/reviewed |
| No mention of architecture-simplification programme | `architecture-simplification-implementation-path.md` is the active playbook |

**Action:** Full rewrite to reflect post-1.0.0 reality

### 1.2 `AGENTS.md` (repo root) — STALE

| Line | Claims | Reality |
|------|--------|---------|
| 85 | "Phase 4 active: RxDB for local-first shopping, React Query still serving config/admin data" | React Query fully removed |
| 72 | "Start both apps (Next.js :3000, NestJS :3001)" | Vite SPA, not Next.js |
| 75 | "apps/web/next.config.mjs — Next.js config" | File deleted |
| 6 | "Vite SPA frontend" (correct in header, contradicted later) | Internal inconsistency |

**Action:** Update build/test/run section, key constraints, and key files list

### 1.3 `planning/tickets/user-stories/README.md` — STALE (Jun 14)

- US-9 (Shopping Lifecycle) listed as "Planned" but doesn't mention GROCERUN-64 (collaborative shopping — exclusive shopping lock removed)
- US-7 (Dashboard) still says "archived lists pending" — no update since June
- US-10 (Settings) says "profile/theme pending" — no update on auth consolidation (GROCERUN-69) impact
- "Last Updated: June 14, 2026"

**Action:** Update for collaborative shopping, auth consolidation, and current feature status

---

## Category 2 — Completed Ticket/Phase Docs (ARCHIVE TO `planning/archive/`)

### 2.1 `PHASE-2-MIGRATION.md` — DONE

- Status header: "COMPLETE ✅"
- All actions migrated, phase merged
- **Action:** Move to `planning/archive/phase-migration/`

### 2.2 `PHASE-3-MIGRATION.md` — DONE

- Status header: "Planning" (stale — Phase 3 was delivered, 19 commits merged)
- Branch `feature/phase-3-client-fetch` merged
- **Action:** Move to `planning/archive/phase-migration/`

### 2.3 `PHASE-4-MIGRATION.md` — DONE

- Status header: "Delivered baseline; strategic hardening moved to Phase 5"
- Phase 4 complete, Phase 5 complete
- **Action:** Move to `planning/archive/phase-migration/`

### 2.4 `PHASE-5-SIMPLIFICATION.md` — SUPERSEDED

- Status header: "Planned" (stale — phase is complete)
- Explicitly superseded by `architecture-simplification-implementation-path.md` (line 54: "remains useful history")
- **Action:** Move to `planning/archive/phase-migration/`

### 2.5 `phase-2-api-proxy.md` — SUPERSEDED

- Own header: "SUPERSEDED by PHASE-2-MIGRATION.md"
- Explicitly marked as historical reference
- **Action:** Move to `planning/archive/phase-migration/`

### 2.6 `2026-06-09T225645_dependency-cleanup-audit.md` — DONE

- Next.js completely removed, Vite SPA in place
- Dependency cleanup complete per release notes
- **Action:** Move to `planning/archive/`

### 2.7 `2026-06-10T003629_domain-model-audit-fixes.md` — DONE

- "17/17 findings resolved" per PROJECT-STATUS
- All 5 groups (A–E) completed
- **Action:** Move to `planning/archive/`

### 2.8 `2026-06-10T230536_data-migration-strategy.md` — DONE

- Status: "Implemented"
- `migrate-prod-baseline.sh` created and verified
- **Action:** Move to `planning/archive/`

### 2.9 `google-only-auth-cleanup.md` — DONE

- Status: "DONE"
- Concerns now addressed by GROCERUN-69 (auth consolidation) work
- **Action:** Move to `planning/archive/`

### 2.10 `grocerun-64-collaborative-shopping-analysis.md` — DONE

- GROCERUN-64 is complete (review approved Aug 5)
- Implementation delivered, ticket is done
- **Action:** Move to `planning/archive/`

### 2.11 `sync-overfetch-analyze.md` — SUPERSEDED

- Status: "Open" (stale)
- Analysis of 7-request-per-toggle problem
- Partially addressed by GROCERUN-61 (SSE transport overfetch fix), now superseded by the architecture-simplification programme (GROCERUN-71 collection policy, GROCERUN-70 duplicate writes)
- **Action:** Move to `planning/archive/` with a note pointing to GROCERUN-61/71

### 2.12 `testing-strategy-adaptation-plan.md` — DONE

- ADR 008 created, testing strategy adapted
- Playwright suite rebuilt (3 journey specs), Vitest pyramid in place
- **Action:** Move to `planning/archive/`

### 2.13 `household-invitation-system.md` — DONE (design, not phase)

- US-3 (Household Collaboration) is "Implemented" per user-stories README
- Invitation system is live (InvitationManager component in cluster analysis)
- This is a design doc, not a migration ticket — check if it's been promoted to wiki/technical-design/
- **Action:** Move to `planning/archive/` (or promote to `wiki/technical-design/` if still canonical)

---

## Category 3 — Orphan / Delete

### 3.1 `PHASE5-IMPL-NOTES.md` (repo root) — DELETE

- Header: "Working file. Appended after each completed change. Deleted at PR merge."
- Phase 5 is complete, PR merged, file still exists at repo root
- **Action:** Delete

---

## Category 4 — Overlapping / Duplicate Content

### 4.1 Three testing docs → consolidate

| File | Date | Status | Issue |
|------|------|--------|-------|
| `test-design-strategy.md` | Jan 10 | "Active" | Written for Phase 2 era; references Playwright-heavy approach that was later replaced |
| `test-scenarios.md` | Jan 12 | "Updated" | Fixture-based approach; E2E suite was rebuilt to 3 journey specs in June |
| `testing-strategy-adaptation-plan.md` | ~Jun | Done | Superseded by ADR 008 |

**Action:** Archive `testing-strategy-adaptation-plan.md` (done). Update `test-design-strategy.md` and `test-scenarios.md` to reference ADR 008 as the current strategy, or archive both if ADR 008 + `wiki/rules/testing-standards.md` are sufficient.

### 4.2 Two notification data model docs → consolidate

| File | Status | Purpose |
|------|--------|---------|
| `notification-data-model-analysis.md` | "PROCEED" | Ticket analysis (clarity assessment, affected code) |
| `notification-data-model.md` | "Planned" | Full ticket (acceptance criteria, implementation plan) |

**Issue:** Two files for the same Plane ticket (GROCERUN-32). The analysis is a precursor to the ticket. Normal flow would archive the analysis after the ticket is created.

**Action:** Mark `notification-data-model-analysis.md` as superseded by `notification-data-model.md`, or merge the useful content and archive the analysis.

### 4.3 SSE/sync analysis scattered across 3+ files

| File | Location | Status |
|------|----------|--------|
| `sync-overfetch-analyze.md` | tickets/ | Open (stale) |
| `2026-07-10T0000_sse-sync-split-analysis.md` | brainstorm/ | "Analysis complete, awaiting comments" |
| `architecture-simplification-implementation-path.md` | tickets/ | Active (supersedes both) |

**Action:** Archive `sync-overfetch-analyze.md`. The brainstorm stays per workflow (historical context). The implementation path is authoritative.

---

## Category 5 — Reviews (NO INDEX)

### 5.1 No `planning/reviews/README.md`

10 review files spanning Jun–Aug with no index. Only 1 archived.

**Completed reviews (archive candidates):**
- `2026-06-10_domain-model-audit.md` — superseded by Phase 5b fixes
- `2026-06-10_testing-approach-audit.md` — superseded by ADR 008
- `2026-06-11_review_nextjs-to-spa-refactor.md` — Next.js removal complete
- `2026-06-12_codebase-audit.md` — 26 findings, all addressed in Phase 5c
- `2026-06-13_whole-codebase-domain-simplicity-audit.md` — completed audit
- `2026-06-22_lifecycle-pillars-rubric.md` — lifecycle rubric established

**Active/recent reviews (keep):**
- `2026-08-03_review_feat-grocerun-51-validated-config.md` — GROCERUN-51 needs changes
- `2026-08-04_review_fix-sse-transport-overfetch.md` — GROCERUN-61 needs changes
- `2026-08-05_review_feat-grocerun-64-collaborative-shopping.md` — GROCERUN-64 approved (archiveable, but recent)
- `2026-08-05_review_feature-grocerun-69-auth-consolidation.md` — GROCERUN-69 needs changes

**Action:** Create `planning/reviews/README.md` index. Move the 6 completed June reviews to `planning/archive/reviews/`.

---

## Category 6 — Wiki / ADR Issues

### 6.1 ADR numbering collision — two "005" ADRs

| File | Status | Topic |
|------|--------|-------|
| `005-e2e-testing.md` | Superseded by ADR 008 | Playwright + Vitest strategy |
| `005-testing-tool-evaluation.md` | Superseded by ADR 008 | E2E tool evaluation |

Both are marked superseded, so no functional issue. But two ADRs sharing number "005" is a numbering collision.

**Action:** Renumber one (e.g., `005-testing-tool-evaluation.md` → `005b-testing-tool-evaluation.md` or fold into `005-e2e-testing.md` as a section, since both cover the same decision space).

### 6.2 Wiki content may reference stale architecture

Not audited in detail — wiki should be checked for Next.js-era references, React Query mentions, and Phase 4/5-era claims that the architecture-simplification programme revisits. This is explicitly deferred to GROCERUN-66 (documentation reconciliation), but a quick scan is warranted.

**Action:** Light scan of `wiki/architecture/` and `wiki/technical-design/` for Next.js or React Query references. Full review is GROCERUN-66 scope.

---

## Category 7 — Brainstorms (STATUS CHECK)

| File | Status | Notes |
|------|--------|-------|
| `2026-06-11T1346_dex-multi-auth-pivot.md` | DEFERRED | Correct — stays as-is |
| `2026-06-13T0000_ux-refinement-local-first-shopping.md` | NOT STARTED | Partially stale — shopping lock now removed by GROCERUN-64; some UX gaps may be resolved. Needs a status refresh |
| `2026-07-10T0000_sse-sync-split-analysis.md` | Analysis complete, awaiting comments | Partially addressed by GROCERUN-61. Oracle analysis is sound. Stays as historical context |
| `2026-07-31T2321_photo-field-on-shopping-list-items.md` | Exploring → promoted | Promoted to ticket `GROCERUN-14-photo-field-on-items.md`. Stays as historical context per workflow |
| `2026-07-31T2321_photo-field-on-shopping-list-items-audit.md` | Oracle audit | Stays with its brainstorm |

**Action:** Update `2026-06-13T0000_ux-refinement-local-first-shopping.md` status to reflect GROCERUN-64 impact (exclusive lock removed). Others are fine.

---

## Summary Table

| # | File | Action | Priority |
|---|------|--------|----------|
| 1 | `planning/tickets/PROJECT-STATUS.md` | Rewrite | HIGH |
| 2 | `AGENTS.md` | Update build/test/run + constraints | HIGH |
| 3 | `planning/tickets/user-stories/README.md` | Update | HIGH |
| 4 | `PHASE5-IMPL-NOTES.md` | Delete | HIGH |
| 5 | `PHASE-2-MIGRATION.md` | Archive | MED |
| 6 | `PHASE-3-MIGRATION.md` | Archive | MED |
| 7 | `PHASE-4-MIGRATION.md` | Archive | MED |
| 8 | `PHASE-5-SIMPLIFICATION.md` | Archive | MED |
| 9 | `phase-2-api-proxy.md` | Archive | MED |
| 10 | `2026-06-09T225645_dependency-cleanup-audit.md` | Archive | MED |
| 11 | `2026-06-10T003629_domain-model-audit-fixes.md` | Archive | MED |
| 12 | `2026-06-10T230536_data-migration-strategy.md` | Archive | MED |
| 13 | `google-only-auth-cleanup.md` | Archive | MED |
| 14 | `grocerun-64-collaborative-shopping-analysis.md` | Archive | MED |
| 15 | `sync-overfetch-analyze.md` | Archive | MED |
| 16 | `testing-strategy-adaptation-plan.md` | Archive | MED |
| 17 | `household-invitation-system.md` | Archive or promote to wiki | MED |
| 18 | `planning/reviews/` (6 Jun reviews) | Archive + create README index | MED |
| 19 | `wiki/adr/005-*` (2 files) | Fix numbering collision | LOW |
| 20 | `test-design-strategy.md` + `test-scenarios.md` | Update or archive | LOW |
| 21 | `notification-data-model-analysis.md` | Mark superseded by ticket | LOW |
| 22 | `brainstorm/2026-06-13T0000_ux-refinement...` | Status refresh | LOW |

---

## Recommended Cleanup Order

**Wave 1 — Fix the source-of-truth docs (stops active misinformation):**
1. Delete `PHASE5-IMPL-NOTES.md`
2. Rewrite `PROJECT-STATUS.md`
3. Update `AGENTS.md`
4. Update `user-stories/README.md`

**Wave 2 — Archive the completed era (reduces clutter):**
5. Create `planning/archive/phase-migration/`
6. Move 5 phase migration docs there
7. Move 7 completed ticket/analysis docs to `planning/archive/`
8. Create `planning/reviews/README.md` index
9. Move 6 completed June reviews to `planning/archive/reviews/`

**Wave 3 — Fix overlaps and low-priority items:**
10. Fix ADR 005 numbering
11. Consolidate testing docs
12. Update notification analysis status
13. Refresh brainstorm status for UX refinement doc

---

## Files NOT Audited (Out of Scope)

- `wiki/architecture/` — light scan recommended, full review is GROCERUN-66 scope
- `wiki/technical-design/` — same
- `wiki/rules/` — assumed current (coding-standards.md created in Phase 5, others may need checking)
- `wiki/deployment/` — may have stale Docker/Next.js references
- `apps/web/wiki-legacy/` — archived by definition, no action needed
- `planning/tickets/PRODUCT-EVOLUTION-SPEC.md` — roadmap doc, unclear if stale or evergreen
- `planning/tickets/forgejo-migration.md` — all items "🔲", status unclear (parked? abandoned?)