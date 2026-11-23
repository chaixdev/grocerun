---
name: refine-plan
description: Explore the codebase to verify a spec's affected areas, brainstorm solution alternatives against documented ADRs/constraints/designs/conventions, grill the chosen approach adversarially, and write plan.md with ordered delivery slices and a Test Design behaviour list. Use after spec.md is approved — step 2 of the dev mini-cycle.
---

# Refine Plan

Turn an approved `spec.md` into a plan the team can implement against: explore the codebase and existing documentation, propose alternatives, pick one, then grill that choice adversarially before committing to it. This is where "how" gets decided — the spec already settled "what" and "why".

Load these skills:

- **`orchestrator`** — role routing, parallel recon dispatch contracts (`explorer`, `librarian`, `designer`), and optional architectural consultation (`oracle`).
- **`grilling`** — frontier interrogation mechanics aimed at solution design.
- **`docs-aware`** — read `docs/README.md` and search `docs/adr/`, `docs/constraints/`, `docs/technical-design/`, `docs/functional-requirements/`, `docs/glossary.md`.
- **`test-design`** — seams, test levels, per-slice behaviour list, and red-first rules.
- **`coding-standards`** — check only the topic file(s) matching the surfaces this plan touches.

## Steps

1. **Read `specs/<slug>/spec.md`.** It's the starting fact set. If it doesn't exist or has unresolved open questions, stop and say so — Step 2 isn't the place to resolve Step 1 ambiguity.
2. **Exploration.** Delegate fact-finding via `subagent` rather than reading the codebase inline turn-by-turn:
   - Dispatch **`explorer`** (in parallel lanes when helpful) to map the task to actual code in `apps/` and prior art in `docs/`: touched modules, existing constraints, risks, and `file:line` connections. Verify or correct `spec.md`'s affected-areas guess; if wrong, update `spec.md` (living document) and note the correction.
   - Dispatch **`librarian`** when external library/framework documentation is needed to evaluate options.
   - If the task touches `apps/web/src/features/` or `components/`, consult **`designer`** on UI/UX layout, mobile touch ergonomics, and visual/interaction states.
   - Brainstorm alternatives from the recon fact sheets. When alternatives carry architectural tension against ADRs or RxDB/Prisma/OIDC constraints, dispatch **`oracle`** to pressure-test candidate options before settling.
3. **Seed the frontier and grill**, per `grilling`, aimed at solution design: architecture, API/DTO/RxDB/Prisma changes, UI states, failure modes, over/under-engineering. **Bound the scope:** every concept, endpoint, field, or artifact introduced must carry an explicit delivered-vs-deferred boundary, and each method/field/hook is delivered in the slice whose caller first uses it (future-milestone stubs get signature only, no logic and no tests). Present alternatives with pros/cons — the user picks the approach.
4. **Materialize the delivery slices.** Decompose the chosen approach into ordered slices — one coherent, reviewable commit each, with an exit criterion naming behaviours (not "tests green"). Slices are a floor, not a contract: Step 3 may reshape them, recording deviations.
   4b. **Design the tests** (load `test-design`). For each slice write the behaviour list: `behaviour (AC/EC) → seam → level → failure someone would notice → where it runs in CI` (verified against `.github/workflows/test.yml`). Flag local-only tests (such as Playwright E2E) explicitly. Grill the behaviour list for duplicates across levels, missing harnesses for concurrency/offline/clock cases, or tests of unreachable code.
5. **Write the plan as soon as the frontier empties** (no separate pre-write stop). Write `specs/<slug>/plan.md` following `.opencode/skills/refine-plan/plan-template.md`. Record the adversarial review outcome as `Concern raised → Resolution` pairs.
6. **Optional independent review (`plan-review`).** If requested (or to stress-test the Viability gate), dispatch `plan-reviewer` (or `oracle` fallback) against `plan.md`, fold in factual/citation fixes, and surface decision-bearing findings.
7. **Single Gate 2 handoff (approval + `plan:` commit confirmation).** Present a compact summary of `specs/<slug>/plan.md` (chosen approach, trade-offs, adversarial review outcome, ordered slices with Test Design behaviour lists, and any open `plan-reviewer` items) plus the proposed `plan:` commit message per `commit-style`. State explicitly that **confirming `plan.md` commits the plan and authorizes unattended Step 3 execution across all approved delivery slices and their confirmed behaviour lists (auto-chaining into Step 4's initial code review generation once all slices are green)**.
