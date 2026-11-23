---
name: docs-aware
description: Load Grocerun's canonical documentation taxonomy (docs/README.md) before grilling or planning, checking ADRs, constraints, functional requirements, technical designs, and glossary instead of re-deriving them. Use during Step 2 (refine-plan) or whenever checking documented architecture.
---

# Docs-Aware

Read `docs/README.md` first. It defines the engineering taxonomy (`adr/`, `diagrams/`, `constraints/`, `functional-requirements/`, `technical-design/`, `glossary.md`, `external/`) and the boundary with external-facing `wiki/` (`app-features.md`, `self-hosting.md`).

For the task at hand, search `docs/` selectively rather than reading every file:

- Check `docs/glossary.md` for every domain term touched by the task.
- Search `docs/adr/` (`GRO-ADR-NNN`) for prior decisions bearing on the problem.
- Search `docs/constraints/` for NFRs, offline/sync limits, and binding invariants.
- Search `docs/functional-requirements/` (`GRO-FR-NNN`) for existing product behaviour.
- Search `docs/technical-design/` for implemented mechanics before asking the user how something works.

Repo-specific coding conventions ("how should this be written") live in `.opencode/skills/coding-standards/`, not in `docs/`. Load `coding-standards` when evaluating code-level conventions.

Prefer delegating multi-file `docs/` sweeps to `explorer` (Step 2+) rather than reading dozens of docs inline. Never write canonical docs mid-task — note new/changed terms, decisions, designs, or `wiki/` guide updates for Step 5 (`docs-promote`).
