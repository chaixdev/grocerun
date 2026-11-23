---
name: docs-promote
description: Read completed task artefacts (spec, plan, code-review) and git diff against the docs/ and external wiki/ taxonomy, propose candidates (Gate 5.1), draft in-session via doc-writer, dispatch docs-review for independent audit, and present audited diffs for docs: commit (Gate 5.2). Use for step 5 after code review is accepted.
---

# Docs Promote

Promote surviving knowledge from a completed task into canonical documentation (`docs/`) and — when user-visible UI flows or Docker/self-hosting setup changed — external guides (`wiki/`). The git diff from the task IS the proposal; no separate staging file.

Load `orchestrator` (role routing), `docs-aware` (taxonomy), `doc-writer` (in-session drafting), and `commit-style`. Dispatch independent review via `docs-review` (`docs-reviewer` agent, or `oracle` fallback).

## Phase 1 — Gather

Read the task's full artefact set:
1. `specs/<slug>/spec.md` — acceptance criteria, edge cases, domain terms
2. `specs/<slug>/plan.md` — design decisions, rationale, prior-art survey
3. `specs/<slug>/code-review.md` — findings, fix notes, positive notes
4. The git diff for the task vs. merge-base
5. Any deferred promotion notes surfaced during Steps 2–4

## Phase 2 — Evaluate

Evaluate every destination in `docs/README.md` plus external `wiki/`:

| Destination | Promote? | What | Rationale |
|---|---|---|---|
| `docs/adr/` | Yes/No | Specific decision (`GRO-ADR-NNN`) | Why it's durable and future devs need the "why" |
| `docs/diagrams/` | Yes/No | Specific `.puml` diagram | Shared or C4 view aiding understanding beyond prose |
| `docs/constraints/` | Yes/No | Specific constraint | Non-functional limit or binding invariant shaping design |
| `docs/functional-requirements/` | Yes/No | Specific behaviour (`GRO-FR-NNN`) | Observable behaviour outliving the task spec |
| `docs/technical-design/` | Yes/No | Specific mechanic | Non-obvious feature mechanic worth documenting |
| `docs/glossary.md` | Yes/No | Specific term(s) | New, ambiguous, or repo-specific term |
| `.opencode/skills/coding-standards/` | Yes/No | Specific rule (`TRACK-NN`) | Codifiable repo convention worth enforcing |
| `wiki/` *(external-only)* | Yes/No | `app-features.md` / `self-hosting.md` | User-visible UI/workflow change or Docker/env/OIDC setup change |

If no destination needs changing, state `"Nothing to promote"` explicitly with rationale. `docs/external/` is not a promotion target (handled by `docs-import`).

## Phase 3 — Gate 5.1: Propose and Confirm Candidates

Present the routing table to the user. Wait for confirmation of which rows to promote before drafting.

## Phase 4 — Unattended Batch Drafting & Docs Review

Once confirmed:
1. **Draft all confirmed candidates in-session** via `doc-writer` (reading destination conventions and verifying `file:line` citations).
2. **Dispatch `docs-review` (`docs-reviewer` agent, or `oracle` fallback) immediately** on the complete documentation diff.
3. **Reconcile findings in-session:** Spot-check findings and fold in factual, `file:line`, link, glossary, and `docs/`-vs-`wiki/` boundary fixes. Re-run `docs-reviewer` if structural doc edits were needed.

## Phase 5 — Gate 5.2: Audited Diff Review & Commit Confirmation

Present all audited documentation diffs together with the `docs-reviewer` verdict and proposed `docs:` commit message (`docs: <summary>` + `Task: <slug>`). Wait for user go-ahead per `commit-style`, then stage and commit. Never push or merge.
