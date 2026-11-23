# Methodology

How agent-assisted development runs in Grocerun using OpenCode V2 (`oh-my-opencode-slim`). Git history is the audit trail: each step that advances a specification produces a commit. Each non-trivial task gets a workspace under `specs/<YYYYMMDD>-<slug>/`.

## When This Applies

Use this cycle for features, fixes, and refactors with concrete acceptance criteria and discoverable scope. Skip it for trivial one-line edits or purely ad-hoc exploration.

## The Cycle at a Glance

```plantuml
@startuml
participant "User (Engineer)" as U
participant "Orchestrator" as A
participant "Artefacts (specs/)" as D
participant "Code" as C

== 1. Refine Intent Into Spec ==
U -> A: Analyze task (grill until frontier empties; NO code reads)
A -> D: Write spec.md immediately when frontier empties
A --> U: Gate 1: Present written spec.md + proposed spec: commit message
U -> A: Approve & confirm commit
A -> D: Commit spec.md

== 2. Create a Plan ==
U -> A: Design solution (explorer/librarian/designer recon + grill slices & test design)
A -> D: Write plan.md immediately when frontier empties
A --> U: Gate 2: Present written plan.md + proposed plan: commit message
U -> A: Approve plan & confirm commit (authorizes unattended Step 3 + Step 4 review)
A -> D: Commit plan.md

== 3. Implementation (Hands-Off) ==
loop Each approved delivery slice
    A -> C: Dispatch @fixer or @designer (red-green-break-it + quality gates)
    A -> D: Reconcile spec.md & fill test names in plan.md
    A -> C: Commit green slice (impl:, no per-slice prompt)
end

== 4. Code Review (Auto-Chained from Step 3) ==
A -> D: Run parallel code-reviewer tracks (A-H) + Track T, write code-review.md
A --> U: Gate 4.1: Present findings for batch disposition
U -> A: Batch-select findings, approve remedies (& optionally accept once green)
loop Each approved finding (unattended)
    A -> C: Dispatch @fixer/@designer for test-first fix + gates + focused re-review
    A -> D: Update code-review.md, reconcile spec.md/plan.md
    A -> C: Commit approved fix (review:, one atomic commit per finding)
end
U -> A: Gate 4.2: Accept implementation (if not bundled in Gate 4.1)

== 5. Documentation Promotion ==
A --> U: Gate 5.1: Present promotion routing table (docs/ + external wiki/)
U -> A: Confirm candidate rows
A -> D: Unattended: draft all confirmed docs (doc-writer) + docs-reviewer + fold fixes
A --> U: Gate 5.2: Present audited doc diffs + proposed docs: commit message
U -> A: Approve & confirm commit
A -> D: Commit promoted docs

== 6. Process Review ==
A --> U: Gate 6: Present evidence-backed process diff proposals + open frustration prompt
U -> A: Select proposals (plus additions) & confirm process: commit
A -> D: Apply & commit process improvements
@enduml
```

## Task Artefacts

Everything for one task lives together under `specs/<YYYYMMDD>-<slug>/`:

```text
specs/20261123-example-feature/
├── spec.md             # Step 1: living what/why specification
├── plan.md             # Step 2: exploration -> approach -> test design -> slices
└── code-review.md      # Step 4: findings -> batch disposition -> fix notes
```

`spec.md` is a **living document**: updated directly during Steps 3 and 4 when reality shifts, rather than creating separate implementation-notes files.

## Step Details

### Step 1: Refine Intent Into Spec

```plantuml
@startuml
participant "User" as U
participant "Orchestrator" as A
participant "specs/<slug>/" as D

U -> A: Start task / backlog item
loop Grill until frontier empties (no code reads)
    A --> U: Ask 1-2 highest-value what/why questions
    U -> A: Clarify scope, ACs, edge cases
end
A -> D: Write spec.md immediately when frontier empties
A --> U: Gate 1: Recap spec.md (+ optional plan-reviewer notes) & propose spec: commit
U -> A: Approve & confirm commit
A -> D: Commit spec.md
@enduml
```

- **Produces:** `specs/<YYYYMMDD>-<slug>/spec.md`
- **Gate:** Clarity — scope, ACs (`AC-NNN`), and edge cases (`EC-NNN`) unambiguous.
- **Boundary:** Never dispatch `explorer` or read source code in Step 1. Reject implementation ("how") leaks into Step 2 notes.
- **Skills:** `refine-spec`, `grilling`, `orchestrator`.

### Step 2: Create a Plan

```plantuml
@startuml
participant "User" as U
participant "Orchestrator" as A
participant "specs/<slug>/" as D

U -> A: Design solution
A -> A: Parallel recon (@explorer on apps/ & docs/, @librarian, @designer if UI)
A --> U: Present options (A/B + trade-offs)
loop Grill until frontier empties
    U -> A: Choose approach, grill slices & per-slice behaviour lists
    A --> U: Update frontier
end
A -> D: Write plan.md immediately when frontier empties
A --> U: Gate 2: Present written plan.md + proposed plan: commit
U -> A: Approve plan & confirm commit (authorizes unattended Step 3 + Step 4)
A -> D: Commit plan.md
@enduml
```

- **Produces:** `specs/<YYYYMMDD>-<slug>/plan.md` (exploration, options, chosen approach, Test Design behaviour list, ordered slices).
- **Gate:** Viability — implementable, aligned with `docs/` and `.opencode/skills/coding-standards/`, behaviour list mapped to Vitest/Playwright seams.
- **Skills:** `refine-plan`, `grilling`, `docs-aware`, `test-design`, `coding-standards`, `orchestrator`.

### Step 3: Implementation (Hands-Off)

- **Produces:** Atomic `impl:` commits + passing `npm run lint`, `npm run typecheck`, `npm test` (plus local `e2e:run` when scoped) + updated `spec.md` & mapped test names in `plan.md`.
- **Execution:** Orchestrator iterates approved slices sequentially without per-slice prompts (pausing only on behaviour-list/scope deviation or 2+ gate failures escalated to `@oracle`). UI slices route to `@designer` (orchestrator polishes user-facing copy afterward without flattening layout); backend/sync/DTO slices route to `@fixer`.
- **Auto-chain:** After the final green slice commits, immediately run Step 4 Phases 0–4 to produce `code-review.md`.
- **Skills:** `implement`, `test-design`, `coding-standards`, `commit-style`, `orchestrator`.

### Step 4: Code Review

- **Produces:** `specs/<slug>/code-review.md` + atomic `review:` fix commits.
- **Execution:** Phase 1 gates relevant tracks from `A`–`H` (`coding-standards`) + Track `T` (`test-design`); Phase 2 runs parallel `code-reviewer` dispatches (`oracle` fallback); Phase 3 arbitrates in-session; Phase 4 presents triage manifest for **batch disposition**; approved fixes execute sequentially via `@fixer`/`@designer` with red-first tests and one `review:` commit per finding.
- **Skills:** `impl-review`, `test-design`, `coding-standards`, `docs-aware`, `commit-style`, `orchestrator`.

### Step 5: Documentation Promotion

```plantuml
@startuml
participant "User" as U
participant "Orchestrator" as A
participant "docs/ & wiki/" as D

A -> D: Read spec + plan + code-review + git diff
A --> U: Gate 5.1: Present promotion routing table (docs/ + external wiki/)
U -> A: Confirm candidate rows
A -> A: Unattended: draft confirmed pages (doc-writer)
A -> A: Unattended: run docs-reviewer & fold fixes
A --> U: Gate 5.2: Present audited diffs + docs-reviewer verdict + docs: commit
U -> A: Approve & confirm commit
A -> D: Commit promoted docs
@enduml
```

Promotion targets: `docs/adr/`, `docs/diagrams/`, `docs/constraints/`, `docs/functional-requirements/`, `docs/technical-design/`, `docs/glossary.md`, `.opencode/skills/coding-standards/`, and external `wiki/` (`app-features.md` / `self-hosting.md` when user-visible UI or Docker/env setup changed).

- **Skills:** `docs-promote` (or `docs-import` for `docs/external/`), `doc-writer`, `docs-review`, `docs-aware`, `commit-style`.

### Step 6: Process Review

User-owned reflection in a **single combined turn**: read task artefacts + git log, present categorized evidence-backed diff proposals (against `.opencode/skills/`, `.opencode/agents/`, `docs/methodology.md`, `AGENTS.md`, `specs/README.md`, `docs/glossary.md`) together with an open prompt for user frustrations and a draft `process:` commit message; apply accepted edits on confirmation.

## Quality Gates & Subagent Boundaries

| Gate | Between | What must pass | Blocks |
|---|---|---|---|
| Clarity | 1 → 2 | `spec.md` clear, `Open questions` empty/deferred | Planning without a clear spec |
| Viability | 2 → 3 | `plan.md` aligned with `docs/`, slices + Test Design confirmed | Coding without a plan |
| Static | 3 → 4 | `lint`, `typecheck`, `npm test` green; every behaviour row mapped & shown red/green + break-it (or structural check for exempt doc slices) | Review of broken/untested code |
| User review | 4 → 5 | All `code-review.md` findings dispositioned; user accepts implementation | Doc promotion before sign-off |
| Promotion | 5 → 6 | Durable truths promoted to `docs/` (+ `wiki/` if applicable) & audited by `docs-reviewer` | Silent doc rot |
| Process | 6 only | Concrete workflow friction addressed | Stagnant process |

Subagents never commit, never push, never merge, and never edit `specs/<slug>/*`. `opencode.json` blocks `git push*` and `git remote *`.

## Commit Prefixes

| Step | Prefix | Purpose |
|---|---|---|
| 1 | `spec:` | Baseline `spec.md` |
| 2 | `plan:` | Approved `plan.md` |
| 3 | `impl:` | Green delivery slice (+ aligned `spec.md`/`plan.md`) |
| 4 | `review:` | Atomic code-review fix (+ `code-review.md` update) |
| 5 | `docs:` | Promoted/imported `docs/` and external `wiki/` updates |
| 6 | `process:` | Workflow, skill, agent, or `AGENTS.md` improvements |
