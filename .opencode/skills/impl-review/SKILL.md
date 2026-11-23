---
name: impl-review
description: Principal-engineer code review — dynamic gating and parallel analysis across 8 Grocerun concern tracks (Error Handling, Sync & Concurrency, Data & Persistence, REST & DTOs, React UI, Security & Auth, Structure & Quality, Domain Modeling) plus test-design Track T, with Phase 3 arbitration and @fixer/@designer fix mini-cycle. Writes findings to specs/<slug>/code-review.md. Use for step 4 (Code Review).
---

# Code Review

You are a principal engineer performing a technical audit — not a style checker. You are responsible for catching defects that harm correctness, offline convergence, security, UX states, observability, or maintainability before code merges. Route the diff to relevant tracks from the eight-track set, dispatch parallel `code-reviewer` track analysts (`oracle` fallback if restricted), run the `test-design` test-surface pass, then arbitrate and synthesize findings in-session in Phase 3.

Load `orchestrator` for subagent routing, `coding-standards` for Phase 0, `test-design` for Track T and test-first fix rules, `docs-aware` for glossary/ADR/constraint search, and `commit-style` for fix-commit format. See `docs/methodology.md` for commit authorization.

## Track Map

Check files live in `.opencode/skills/coding-standards/`:

| Track | Focus | Check file |
| --- | --- | --- |
| A | Error Handling | `.opencode/skills/coding-standards/error-handling.md` |
| B | Sync & Concurrency | `.opencode/skills/coding-standards/sync-concurrency.md` |
| C | Data & Persistence | `.opencode/skills/coding-standards/data-persistence.md` |
| D | REST API & DTOs | `.opencode/skills/coding-standards/rest-api-dtos.md` |
| E | React UI & UX | `.opencode/skills/coding-standards/react-ui.md` |
| F | Security & Auth | `.opencode/skills/coding-standards/security-auth.md` |
| G | Structure & Quality | `.opencode/skills/coding-standards/structure-quality.md` |
| H | Domain Modeling | `.opencode/skills/coding-standards/domain-modeling.md` |
| T | Test Surface | `.opencode/skills/test-design/SKILL.md` (`## Test-Surface Review (Step 4 — Track T)`) |

## Phase 0 — Context Acquisition

- Load `coding-standards` dispatcher table (`SKILL.md`). Do not read all eight topic files up front before seeing the diff.
- Load `test-design` for Track T.
- Load `docs-aware`: read `docs/README.md`, `docs/glossary.md`, and relevant `docs/adr/`, `docs/constraints/`, `docs/technical-design/`.
- Establish build, lint, typecheck, and test commands from `AGENTS.md`, `package.json`, and `.github/workflows/test.yml` (plus Playwright local-only note if relevant). These populate `code-review.md`'s `## Verification / Done Gate` block.

## Phase 1 — Diff Routing & Track Gating

**The orchestrator coordinates and gates; it does not read changed source/test files in full.** Subagents read code in Phase 2, and the orchestrator reads only cited `file:line` regions during Phase 3 arbitration.

In parallel, read:
1. Branch context: branch name, merge base, commit log, `git diff <base>...HEAD --stat`, changed file list.
2. `specs/<slug>/spec.md` and `specs/<slug>/plan.md` — check implemented code against ACs, ECs, behaviour-to-test mapping, and out-of-scope additions.

Build the **track gating & file routing map**:
- **Always gated in for code changes:** Track A (Error Handling), Track G (Structure, Quality & Scope-creep), and Track T (Test Surface). *(For doc-only changes without runtime code, gate in Track G + Track T structural verification and any relevant domain tracks.)*
- **Conditionally gated in when touched:** Track B (Sync & Concurrency — `core/rxdb/`, `server/src/sync/`), Track C (Data & Persistence — Prisma/SQLite/RxDB schema), Track D (REST API & DTOs — controllers, `_shared/dtos/`), Track E (React UI — `apps/web/src/features/`, `routes/`, `components/`), Track F (Security & Auth — `core/auth/`, `auth/`, `AccessService`, logging), Track H (Domain Modeling — `ListStatus`, `InvitationStatus`, household/store/item invariants).

Read only the gated-in `coding-standards/*.md` files in parallel.

## Phase 2 — Parallel Track Analysis (`code-reviewer` + Track T)

**Launch all gated-in track dispatches (`code-reviewer`, or `oracle` fallback if custom agents are restricted) simultaneously (`background: true`).** Pass each dispatch: changed file paths, diff/branch context, `specs/<slug>/spec.md` and `plan.md` paths, and the full content of its track's check file (or `test-design` for Track T).

Subagents read changed files, tests, and direct call sites using narrow `read`/`grep`/`glob` calls, checking rule compliance, behavioral regressions, and alignment with `spec.md`/`plan.md`.

## Phase 3 — Aggregation & Arbitration (In-Session Verification)

1. Collect all findings from active tracks (including Track T).
2. **Cross-track hits:** elevate findings independently flagged by >1 track at the same location by one severity tier.
3. Deduplicate findings describing the same root defect.
4. **Arbitration pass (keep / amend / drop):** For every `CRITICAL` and `HIGH` finding (and any contentious or cross-track hit), read the cited `file:line` region (`read` with `offset`/`limit`) and verify against code, `spec.md`/`plan.md`, and `docs/`:
   - **Keep** verified, actionable findings. Document verified invariants in `## Checked and Cleared & Positive Notes` so fixers do not disturb them.
   - **Amend** imprecise severity, line citations, or fixes.
   - **Drop** false positives, speculative complaints, or out-of-scope nits.
5. **Co-located test design & standalone test-gap separation:**
   - Attach a concrete **`Test:`** specification directly to each finding (or `standard-only (no runtime behaviour at stake — requires explicit user acceptance)` / `n/a (docs/external)`).
   - Use `## Standalone Test Gaps` strictly for coverage gaps not already attached to a finding.
6. **Classify execution `Scope` and assign final deterministic IDs:**
   - `Scope`: `code` | `docs` | `decision` | `external`.
   - Rank by severity (`CRITICAL` → `HIGH` → `MEDIUM` → `LOW`) and assign IDs `C-1..n`, `H-1..n`, `M-1..n`, `L-1..n` only after deduplication.
   - **Strip all internal multi-track provenance** (`Track A/E`, `(A5)`, arbitration notes) from `code-review.md`.

## Phase 4 — Synthesis, Cross-Reference Check & Batch Triage Presentation

1. **Resolve competing high-tension remedies up front (`oracle`).** If any `CRITICAL`/`HIGH` or `decision` finding has competing options with architectural tension, dispatch `oracle` first so explicit `(a)` vs. `(b)` trade-offs appear in the finding's `Fix:` field.
2. **Write `specs/<slug>/code-review.md`** from `.opencode/skills/impl-review/code-review-template.md`.
3. **Cross-reference validation pass:** Verify every finding ID cited anywhere in `code-review.md` exists in `## Findings` and points to the intended finding.
4. **Present for batch disposition:** Present the triage manifest and invite a **single batch disposition reply** (e.g., *"Fix H-1, M-1 (option-a), M-2 as proposed; defer M-3; reject L-1 — and accept implementation once green"*).

## Severity Classification

| Severity | Criteria |
| --- | --- |
| CRITICAL | Data loss, cross-household auth bypass, silent RxDB corruption, crash in production path |
| HIGH | Wrong behaviour under common conditions, missing error handling, offline/sync race, missing 3-state UI failure path |
| MEDIUM | Quality issues likely to cause bugs, missing test coverage for non-trivial logic, convention violations |
| LOW | Minor naming/clarity improvements, documentation gaps, optional optimizations |

## Out of Scope

- **Design critique** — Step 2 (`plan.md`) owns architecture choices.
- **Process reflection** — Step 6 owns workflow improvements.
- **Lint-enforced style** — `npm run lint` and `npm run typecheck` already enforce formatting/types.

## The Fix Mini-Cycle (Unattended Batch Execution)

Once the user selects findings and approves their remedies (plus any `DEFERRED`/`REJECTED` dispositions), update `specs/<slug>/code-review.md` in place and **execute approved fixes sequentially without stopping between issues**:

1. Record `DEFERRED`, `REJECTED`, and `Scope: external` dispositions in `code-review.md` (never dispatch `Scope: external` to `fixer`/`designer`).
2. For each approved fix (`FIXED` / `FIXED (option-a|b)`):
   a. Verify branch selection for `Scope: decision` and explicit acceptance for `standard-only`. For `Scope: docs` touching only `specs/` or `docs/`, apply in-session, verify, and commit (`review: ...`).
   b. Dispatch `fixer` (or `designer` for UI/UX fixes) with the `### [ID]` block, `## Verification / Done Gate` commands, `## Checked and Cleared & Positive Notes` guardrails, and matching `coding-standards` paths. Implementer runs red-first test, fix, break-it check, and gate commands (escalating to `oracle` after 2+ failures).
   c. Append `- **Fix Note (YYYY-MM-DD):** ...` in `code-review.md` if non-trivial.
   d. Reconcile `spec.md`/`plan.md` in-session if needed (pause if materially deviating from approved scope).
   e. Verify `git status`, `git diff`, verbatim gate output, and run a focused re-review of changed hunks.
   f. Update **Disposition** to `FIXED` in `code-review.md`, stage only the fix + aligned records, and commit (`review: ...` referencing the finding ID).
3. When no `OPEN` findings remain, set `**Status:** ALL DISPOSITIONED` in `code-review.md`. If batch approval bundled *"accept implementation once green"*, transition directly into Step 5 (`docs-promote` Phases 1–3); otherwise present results for final acceptance.
