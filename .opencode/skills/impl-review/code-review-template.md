# Code Review: {{Title}}

> Step 4 of the dev mini-cycle. Agentic review findings, evolved in place as each finding is resolved — not a point-in-time snapshot. See `docs/methodology.md` Step 4 and `impl-review`'s Fix Mini-Cycle.

**Slug:** {{slug}} | **Reviewed:** YYYY-MM-DD | **Base → Head:** `{{base_sha}}..{{head_sha}}` | **Status:** OPEN | ALL DISPOSITIONED

---

## Summary & Verdict

One paragraph: what changed, overall quality assessment, and the most important finding(s). End with a verdict: **Approve** / **Approve with nits** / **Request Changes**.

## Verification / Done Gate

Exact lint, typecheck, test, build, or structural commands that must pass after every fix commit before handing back:

- **Fast / unit & slice gate:** `{{command}}`
- **Full / CI gate:** `npm run lint && npm run typecheck && npm test` *(note if Playwright `npm run e2e:run -w e2e` is required locally)*

## Priority Action Items (Triage Manifest)

Compact index of all findings in recommended resolution order. Update `Disposition` in place during triage before running the unattended fix loop.

| ID | Severity | Scope | Location | Summary | Disposition |
| --- | --- | --- | --- | --- | --- |
| H-1 | HIGH | `code` | `apps/server/src/...:45` | | OPEN |
| M-1 | MEDIUM | `decision` | `apps/web/src/...:88` | | OPEN |

**Scope values:**
- `code` — self-contained code/test change in this repo (`fixer`/`designer`-executable once approved)
- `docs` — documentation, comment, or `specs/<slug>/*` / `docs/*` alignment update
- `decision` — requires a human choice between explicit `(a)` vs. `(b)` options before execution
- `external` — external infra/OIDC/deployment precondition outside this repo's diff (never dispatched to `fixer`/`designer`)

**Disposition values:** `OPEN` | `FIXED` *(or `FIXED (option-a)`)* | `DEFERRED` | `REJECTED`

---

## Findings

<!--
Assign deterministic severity-prefixed IDs (C-1..n, H-1..n, M-1..n, L-1..n) AFTER deduplication and severity ranking.
Do NOT include internal track provenance (Track A-H/T, sub-agent finding codes, or arbitration chatter).
Co-locate each finding's test requirement directly in its Test field.
-->

### [H-1] {{Short descriptive title}}
- **Severity:** HIGH | **Scope:** `code` | **Disposition:** OPEN
- **Location:** `path/to/file.ts:45-66`
- **Problem:** {{Concrete defect and failure consequence, grounded in file:line}}
- **Fix:** {{Concrete remedy; or for `decision` scope, explicit `(a)` vs. `(b)` options with trade-offs}}
- **Test:** {{Exact test file/seam and red assertion; or `standard-only (no runtime behaviour at stake — requires explicit user acceptance)`; or `n/a (docs/external)`}}
<!-- When dispositioned FIXED and non-trivial, append:
- **Fix Note (YYYY-MM-DD):** {{How it was fixed, why, commit `<sha>`, and `spec.md`/`plan.md` alignment status}}
-->

---

## Standalone Test Gaps

<!-- Strictly for test-surface or coverage gaps NOT already attached to a finding's Test field above. -->

- None.

## Checked and Cleared & Positive Notes

<!-- Document invariants and load-bearing design choices audited and verified clean — and WHY they work — so fixers do not accidentally refactor them. -->

- **{{Area / Invariant}} (`path/to/file.ts:line`):** {{Why the current implementation is sound and must be preserved}}
