---
name: refine-spec
description: Grill the user (via the shared grilling skill) until scope, acceptance criteria, and edge cases have no remaining ambiguity, then write a what/why-only spec.md from the template. Use before planning any non-trivial feature or backlog item — this is step 1 of the dev mini-cycle.
---

# Refine Spec

Turn a vague feature request, user story, or `specs/BACKLOG.md` entry into an unambiguous spec by interrogating the user first, then writing the spec — never the other way around. Plan creation answers "how"; this skill exists so that "how" is the only open question left by the time you get there.

Load `orchestrator` (for role routing and the Step 1 subagent boundary) and `grilling` (for frontier mechanics, decision ownership, and stopping condition). This skill supplies what's specific to Step 1: the categories, the what/why boundary, and `spec-template.md`.

## Steps

1. **Establish the subject.** Read whatever the user passed (a sentence, `specs/BACKLOG.md` item, pasted notes, or a draft `spec.md`). If it's too thin to start from, ask what feature or task this is for before grilling.
2. **Seed the frontier and grill**, per `grilling`. Step 1 does not read code (see Step 3) — **never dispatch `explorer` or read source files in Step 1**. `librarian` is permitted strictly for non-code external domain context; every other item on the frontier is something only the user can answer. Seed it from these categories:
   - **Context** — what's the trigger, who's affected (household member, self-hoster, developer), why now
   - **Scope** — boundaries concrete enough that someone could look at a PR and say in/out
   - **Out of scope** — things a reader would naturally assume are included but aren't
   - **Affected areas (initial guess)** — as reported by the user or backlog item, not verified against code (Step 2 verifies against code)
   - **Acceptance criteria** — functional behavior as Given/When/Then, plus any measurable non-functional threshold (latency, offline resilience, bundle impact, etc.)
   - **Edge cases** — failure modes, offline/concurrent household edits, empty/duplicate/malformed input, auth/revocation
   - **Ambiguities** — anything you'd otherwise have to infer or assume
3. **Reject "how" that leaks in.** If an answer describes implementation (libraries, schemas, endpoints, components), acknowledge it briefly as "carries into Step 2 (`refine-plan`)" and keep grilling on what/why. Likewise, never read code to answer a Step 1 question — if answering requires reading code, that question belongs in Step 2.
4. **Write the spec as soon as the frontier empties** (no separate pre-write "may I generate the file?" stop). Once the frontier is empty or every remaining item is explicitly deferred with a reason, write `specs/<YYYYMMDD>-<slug>/spec.md` at the repo root following `.opencode/skills/refine-spec/spec-template.md`. Number acceptance criteria `AC-001, AC-002, ...` and edge cases `EC-001, EC-002, ...` sequentially.
5. **Optional independent review (`plan-review`).** If the user requested `plan-review` (or wants the Clarity gate stress-tested), dispatch `plan-reviewer` (or `oracle` fallback) against `spec.md`, fold in purely factual fixes, and surface any decision-bearing findings.
6. **Single Gate 1 handoff (review + `spec:` commit confirmation).** Present a compact recap of Context/Scope/Out-of-scope/Affected areas/ACs/Edge cases alongside the written `specs/<YYYYMMDD>-<slug>/spec.md` path (and any open `plan-reviewer` items) and propose the `spec:` commit message per `commit-style`. Wait for explicit user confirmation before committing `spec.md` and entering Step 2.

## Notes

- Fixing a wrong assumption costs a sentence now versus a rewritten PR later — don't shortcut grilling.
- A spec with a non-empty, non-deferred Open Questions section is not done. Say so plainly rather than writing the file anyway.
- Folder slug format is `<YYYYMMDD>-<short-descriptive-slug>` per `specs/README.md` (start date, not completion date).
