# Plan: <topic>

> Step 2 of the dev mini-cycle. Solution space exploration → chosen approach → adversarial review.

**Slug:** <!-- same as directory name --> **Last updated:** YYYY-MM-DD **Status:** EXPLORING | PLANNED

---

## What This Document Answers

- Which areas does this actually affect (verified against code, not guessed)?
- What are the viable approaches and their trade-offs?
- Which approach did we choose and why?
- How does the chosen approach work (architecture, interfaces, UI, test strategy)?
- What ordered slices will this land as, and how is each one verified?
- What pushback came from adversarial review and what changed?

## What's Out of Scope (Deferred)

- **Code correctness** — that's Step 4 (`code-review.md`)
- **Implementation details below the interface level** — those live in git

---

## Exploration

Verification of `spec.md`'s affected-areas guess against the actual codebase — confirmed, corrected, or expanded (updating `spec.md` if needed).

Relevant prior art from `docs/` (ADRs, constraints, functional requirements, technical design, glossary terms) that bears on this problem.

## Problem Statement

Concrete problem framed in solution terms matching `spec.md`.

## Alternatives Considered

### Option A: <name>

_Pros:_
-

_Cons:_
-

### Option B: <name>

_Pros:_
-

_Cons:_
-

## Chosen Approach

**Option:** <!-- which one and why -->

### Design

How it works. Include PlantUML diagrams (`plantuml` fence or `.puml` link) where useful.

### Affected Interfaces

- Shared DTOs (`apps/_shared/dtos/src/`)
- Server API / sync / Prisma schema (`apps/server/`)
- Web routes / hooks / RxDB schemas / UI (`apps/web/`)

### Test Design

Per `.opencode/skills/test-design/SKILL.md`.

**Level decisions.** For each area, the test level and why, and which CI job runs it (verified against `.github/workflows/test.yml`). Flag local-only tests (e.g., Playwright E2E).

**Behaviour list per slice.**

| Slice | ID | Behaviour (AC/EC) | Seam | Level | Fails when / who notices | Runs in | Test (filled in at step 3) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1.1 | <behaviour> | <public boundary> | <level> | <failure someone would notice> | <CI job / local> | |

**Hard cases and harness.** Concurrency, offline windows, clock/expiry, retry behaviours and their deterministic mechanism (`vi.useFakeTimers()`, SQLite transaction test, etc.), or explicit note if unautomated.

**Existing test impact.** Tests to delete, merge, or rewrite, and why.

**Exempt from red-first.** Prisma migrations, config, lifted files, pure renames, doc-only changes, each listed with the break-it or structural check that stands in.

## Delivery Slices

Floor, not a contract — Step 3 iterates in order and records any deviations.

| # | Slice | Intent | Touches | Done when |
| --- | --- | --- | --- | --- |
| 1 | <name> | <what this slice accomplishes> | <files/areas> | <named behaviours from Test Design> |

## Adversarial Review Outcome

- Concern raised: ... → Resolution: ...

## Open Questions

- <!-- questions not yet resolved -->
