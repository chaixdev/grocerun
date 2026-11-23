# Grocerun Documentation Taxonomy

**Status:** Adopted  
**Audience:** Developers and coding agents working on Grocerun

For external-facing end-user and self-hosting guides, see [`wiki/`](../wiki/README.md). For per-task specs, plans, and code reviews, see [`specs/`](../specs/README.md).

## Principles

1. **Engineering truth vs. external guides.** `docs/` holds internal engineering truth (decisions, constraints, requirements, technical designs, shared diagrams, glossary). `wiki/` holds external-facing end-user and self-hosting guides (`app-features.md`, `self-hosting.md`). Never place internal ADRs, coding standards, or implementation mechanics in `wiki/`.
2. **Task artefacts are not documentation.** `specs/<YYYYMMDD>-<slug>/` (`spec.md`, `plan.md`, `code-review.md`) holds the working record of one task. Promotion into `docs/` (and `wiki/` when user/deployment behavior changes) happens deliberately in Step 5 (`docs-promote`).
3. **Separate imported from authored.** External upstream specs or cross-system contracts live behind `docs/external/` with provenance headers. Everything authored for Grocerun lives outside `docs/external/`, organized by kind.
4. **Coding standards are skills, not docs.** Grocerun's stack conventions live as modular concern tracks in [`.opencode/skills/coding-standards/`](../.opencode/skills/coding-standards/SKILL.md), loaded selectively by surface.
5. **Machine-readable and source-cited.** Technical claims cite real source paths at `file:line`. Cross-links use relative Markdown paths verified when written or moved.

## Canonical Set (`docs/`)

| Destination | Holds |
|---|---|
| `docs/adr/` | Architectural decisions (`GRO-ADR-NNN`): context, alternatives, decision, rationale, consequences. Superseded in place. |
| `docs/constraints/` | Binding non-functional requirements, runtime/deployment limits, and prior decisions that constrain new designs. |
| `docs/functional-requirements/` | Observable application behaviour (`GRO-FR-NNN`) grouped by capability ("what it does", stack-independent). |
| `docs/technical-design/` | How implemented features and mechanisms work (flows, data models, failure modes). Follows the code. |
| `docs/diagrams/` | Shared PlantUML (`.puml`) views (C4/system/ER/runtime) referenced by multiple documents. |
| `docs/glossary.md` | Canonical domain and documentation terms. |
| `docs/external/` | Imported or adapted external contracts/specs with provenance headers (`docs-import`). |
| `docs/methodology.md` | The 6-step SDDLC development workflow and quality gates. |
| `docs/README.md` | This taxonomy reference. |

Notes:

- **Diagrams are PlantUML.** Shared or high-level views live as `.puml` files under `docs/diagrams/`. Single-document sequence/state diagrams may use inline `plantuml` code fences. (External `wiki/` guides may keep GitHub-rendered Mermaid.)
- **Permanent identifiers.** Authored ADRs use `GRO-ADR-NNN` (`docs/adr/gro-adr-NNN-slug.md`) and functional requirements use `GRO-FR-NNN`. Identifiers are append-only and never renumbered when splitting or renaming files.
- **No `archive/` folder.** Current docs are edited in place or deleted when obsolete (git history is the audit trail). The sole exception is `docs/adr/`, where reversed decisions stay in place with `Status: Superseded by GRO-ADR-...`.

## Promotion & Import Cycle

Both `docs-promote` (Step 5 from `specs/<slug>/`) and `docs-import` (external material into `docs/external/`) follow the same gated flow:

```plantuml
@startuml
left to right direction
rectangle "External source" as E
rectangle "docs-import" as I
rectangle "Task artefacts\n(specs, plan, diff)" as W
rectangle "docs-promote" as P
rectangle "Draft into docs/ (+ wiki/ if user/ops)" as D
rectangle "Fresh-context docs-reviewer" as R
rectangle "Commit (docs:)" as C

E --> I
W --> P
I --> D
P --> D
D --> R
R --> C
@enduml
```
