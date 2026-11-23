---
name: doc-writer
description: Write or update a single canonical documentation page (docs/, external wiki/, or coding-standards/). Reads destination conventions, cites source code at file:line, uses PlantUML in docs/ where diagrams add value, verifies links, and excludes speculative content.
---

# Doc Writer

Write one canonical documentation page from a confirmed promotion candidate. This skill governs HOW to write — `docs-promote` decides WHAT to write and when.

## Universal Rules (All Destinations)

- **Read the destination folder's `README.md` or existing template first.**
- **Read actual source code for evidence.** Never describe implemented behaviour from memory or `plan.md` alone.
- **Cite source with `file:line`** for every code-behaviour claim in `docs/`.
- **Use PlantUML inside `docs/`** (` ```plantuml ` inline for single-doc topics; standalone `.puml` under `docs/diagrams/` for C4 or multi-doc views). Use Mermaid only in external `wiki/` guides where GitHub renders it natively. Never diagram for decoration.
- **Verify every relative Markdown link resolves** after writing or moving files.
- **Use `docs/glossary.md` terminology consistently**; update the glossary if introducing/changing a domain term.
- **Exclude speculative or unimplemented content** from `docs/` and external `wiki/` (planned/unstarted items belong in `specs/BACKLOG.md` or `specs/<slug>/`).
- **Re-read the written file** to verify formatting, citations, and links.

## Per-Destination Conventions

### ADR (`docs/adr/`)
- File naming: `gro-adr-NNN-short-slug.md` (with `GRO-ADR-NNN` heading).
- Sections: `Date`, `Status` (`Accepted` / `Superseded by GRO-ADR-...`), `Deciders`, `Context`, `Options Considered`, `Decision`, `Rationale`, `Consequences` (`Positive` / `Negative / Trade-offs`), `References`.
- Update the Decision Log table (and relationships tree if applicable) in `docs/adr/README.md`. Edit ADRs in place when superseded rather than deleting them.

### Technical Design (`docs/technical-design/`)
- Sections: Status/Last-updated header, `Overview`, `Related Documentation`, mechanic/flow sections (with PlantUML where helpful), `Failure Modes`, `What Is Not Implemented` (if relevant), and `References` with verified `file:line` citations.
- Add or update the index entry in `docs/technical-design/README.md`.

### Functional Requirements (`docs/functional-requirements/`)
- Capability-grouped files with append-only `GRO-FR-NNN: <title>` records stating **observable behaviour** (not mechanism — would still hold on another stack), numbered Given/When/Then acceptance criteria, and `**Source:**` citing `specs/` and implementation `file:line`.
- Update `docs/functional-requirements/README.md`.

### Constraints (`docs/constraints/`)
- Capability/concern-grouped files stating binding non-functional requirements, external limits, and irreversible architectural boundaries with `file:line` citations and open items. Update `docs/constraints/README.md`.

### Diagrams (`docs/diagrams/`)
- Standalone `.puml` files for C4/system views and diagrams shared across >=2 docs, each starting with a PlantUML comment (`' Reflects: ...`) naming the reflected `apps/` files. Register in `docs/diagrams/README.md`.

### Glossary (`docs/glossary.md`)
- Alphabetized `**Term:** definition` entries (one concise sentence each). Update existing definitions in place rather than duplicating.

### Coding Standards (`.opencode/skills/coding-standards/`)
- One plain Markdown file per concern track (`A`–`H`) with tagged rule IDs (`ERR-NN`, `SYNC-NN`, `DATA-NN`, `API-NN`, `UI-NN`, `SEC-NN`, `STR-NN`, `DOM-NN`), concise rationale, and Grocerun examples. Update `.opencode/skills/coding-standards/SKILL.md` if adding a track.

### External Guides (`wiki/`)
- Strictly external-facing (`wiki/user-guide/app-features.md` for end users; `wiki/deployment/self-hosting.md` for self-hosters).
- Plain, accessible prose without internal `file:line` clutter or engineering ADRs. Keep aligned with shipped UI flows and Docker/env configuration.

### External Material (`docs/external/`)
- Provenance header (`Source`, `Version`, `Upstream key`, `Treatment: verbatim | adapted`), never edit `verbatim` files below the header, update `docs/external/README.md` index table, and log any local divergences in `docs/adr/README.md`.
