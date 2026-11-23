---
name: implement
description: Implement an approved plan.md hands-off and test-first via @fixer and @designer — execute approved slices sequentially (red-green-break-it and local gates per slice), verify diff and evidence in-session, reconcile spec.md and plan.md, commit each green slice, and auto-chain into Step 4 review generation. Use after plan.md is approved for step 3 (Implementation).
---

# Implement

Turn an approved `plan.md` into code, test-first, with the main session acting as orchestrator and delegating slice execution to `@fixer` (headless/backend/sync/wiring slices) and `@designer` (UI/UX slices under `apps/web/src/features/` or `components/`). Because `plan.md` approval in Step 2 already confirmed the ordered delivery slices and their per-slice Test Design behaviour lists, **Step 3 runs hands-off across all approved slices** and pauses only on exception.

Load `orchestrator` for role routing and verification contracts, `test-design` for the loop and evidence rules, `coding-standards` for topic routing, `commit-style` for message format, and `docs/methodology.md` for commit authorization.

## Before Writing Any Code

Read `specs/<slug>/spec.md` (acceptance criteria, edge cases) and `specs/<slug>/plan.md` (chosen approach, affected interfaces, Test Design, ordered delivery slices). If either has unresolved open questions, stop — implementation starting on an unresolved plan is the failure mode Steps 1 and 2 exist to prevent.

Any prerequisite slice the plan names (for example a test-surface cleanup) is done and committed before the first feature slice starts.

## The Unattended Slice Loop

Work through `plan.md` one slice at a time without stopping for user confirmation between slices when the plan holds:

1. **Check the slice's behaviour list against reality (in-session, no stop on match).** Read the current slice's rows from `plan.md`'s Test Design.
   - **If the approved rows still hold:** proceed immediately to step 2 without prompting the user.
   - **If reality requires a deviation** (adding, dropping, or merging behaviour rows, testing at an unconfirmed seam/level, or reshaping slice scope): **pause and confirm the updated behaviour list with the user** before dispatching.
2. **Identify matching `coding-standards` topics & specialist (in-session).** Check `.opencode/skills/coding-standards/SKILL.md`'s dispatch table against what this slice touches and collect the 1–3 matching topic file paths. Route UI/layout/interaction slices to `designer`; route backend/sync/DTO/wiring slices to `fixer`.
3. **Dispatch `fixer` or `designer` via `subagent` for the slice.** Pass:
   - `specs/<slug>/spec.md` and `specs/<slug>/plan.md` paths, slice definition, validation owner (parent orchestrator), and allowed file scope
   - The confirmed behaviour list rows (and any red-first exemptions: Prisma migrations, config, lifted files, pure renames, doc-only updates)
   - `.opencode/skills/test-design/SKILL.md` and the matching `.opencode/skills/coding-standards/<topic>.md` paths
   - Local quality-gate commands (`npm run lint`, `npm run typecheck`, `npm test`, or scoped Vitest commands)
   Inside its child session, the implementer executes the `test-design` loop:
   - **Red, then green, one row at a time:** writes one test, runs it, captures verbatim assertion failure; reads the matching `coding-standards` topic file(s), writes minimum code, runs it, captures green. Exempt categories are written with the code and covered by the break-it or structural check, each named.
   - **Break-it check** for each behaviour with logic: temporarily removes or inverts the key production line, confirms the focused test fails, captures the failure, and restores the line.
   - **Local quality gates:** runs tests, lint, and typecheck locally until green; records verbatim output, exit status, and any skipped/local-only tests (such as Playwright E2E).
   - Subagents never commit and never edit `specs/<slug>/*`.
4. **Escalate to `oracle` on 2+ gate failures.** If `fixer`/`designer` hits 2+ consecutive failures on a test, break-it check, or quality gate, dispatch **`oracle`** with the verbatim failure output and affected paths for root-cause diagnosis before re-dispatching. Pause for the user only if `oracle`'s diagnosis requires a material design or scope change to `spec.md`/`plan.md`.
5. **Verify and reconcile (in-session).** When the subagent returns green:
   - Check that verbatim red/green/break-it (or structural verification for exempt slices) and quality-gate evidence are present.
   - Run `git status` and `git diff` to verify scope alignment (no out-of-scope edits, no task-scoped comments violating `STR-12`). If `@designer` wrote user-facing copy, review and polish wording in-session while preserving visual/layout structure. Trust verbatim gate evidence — do not re-run gates in-session unless you edit code/copy afterward.
   - Update `spec.md` directly for minor factual reconciliations; fill mapped test names/checks into `specs/<slug>/plan.md`.
6. **Commit (in-session, authorized by plan approval).** Stage the completed slice and aligned `spec.md`/`plan.md` updates, inspect the staged diff, and commit using `commit-style` (`impl: ...`), referencing the AC/EC. Proceed immediately to the next slice in `plan.md`.

## When Implementation Is Done (Auto-Chain into Step 4 Review Generation)

Once the final approved slice is green and committed:

1. Summarize Step 3: implemented slices and commit hashes, behaviour list with red/break-it evidence, any `spec.md` reconciliations, which checks ran where, and final gate status.
2. **Automatically transition into Step 4 Phases 0–4 (`impl-review`) in the same run** (unless the user explicitly asked to stop after Step 3): gate in the relevant review tracks, dispatch parallel `code-reviewer` audits + Track T, arbitrate findings in-session, write `specs/<slug>/code-review.md`, and present the findings table for batch disposition.
