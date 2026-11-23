# Adopt SDDLC Workflow and Documentation Taxonomy

## Context

Grocerun's current `.opencode/` agent/skill setup (14 `grocerun-*` skills, 8 slash commands, `wiki/development/agentic-workflow.md`) and `wiki/` + `planning/` split grew organically across five development eras. That setup caused recurring documentation rot (requiring manual catch-up sweeps), fragmented per-task artifacts (`planning/brainstorm/`, `planning/tickets/`, deleted `planning/reviews/`), and bloated rule docs (`wiki/rules/`) loaded wholesale into context.

This task replaces Grocerun's agents/skills/instructions, workflow, and documentation taxonomy wholesale with the **Spec-Driven Development Lifecycle (SDDLC)** model, ported from Claude Code to **OpenCode V2 (`oh-my-opencode-slim`)** and adapted for Grocerun's TypeScript/React/RxDB/NestJS/Prisma/SQLite stack and its external user/self-hoster audiences.

## Scope

1. **OpenCode V2 SDDLC Harness (`.opencode/` + `AGENTS.md`):**
   - Replace `AGENTS.md` and all existing `.opencode/` skills and commands with OpenCode V2 equivalents of the SDDLC workflow (`orchestrator`, `refine-spec`, `refine-plan`, `plan-review`, `implement`, `impl-review`, `docs-promote`, `docs-import`, `docs-review`, `docs-aware`, `doc-writer`, `test-design`, `commit-style`, `grilling`).
   - Map SDDLC subagent roles onto OpenCode's `oh-my-opencode-slim` roster (`@explorer`, `@librarian`, `@fixer`, `@oracle`, plus `@designer` for UI/UX slices and polish) with clear tool/commit boundaries (subagents never commit, push, merge, or edit `specs/<slug>/*`).
   - Replace `wiki/rules/` and Java/Spring examples with a modular 8-track `.opencode/skills/coding-standards/` skill tailored to Grocerun's stack (Vite 6 / React 19 / TanStack Router / Tailwind / shadcn, RxDB 16 / Dexie, NestJS 11, Prisma 7 / SQLite, `oidc-spa`, shared Zod DTOs, Vitest / RTL / Playwright).
   - Update `test-design` seams, test levels, and CI column to match Grocerun's test pyramid (`ADR 008`: Vitest unit, NestJS/SQLite integration, React Testing Library, Playwright E2E) while preserving SDDLC's per-slice behaviour list, red-green-break-it loop, and Track T test-surface audit.
   - Enforce git push/remote safety boundaries in project OpenCode config where supported.
2. **Canonical Engineering Documentation (`docs/`):**
   - Create `docs/` matching the SDDLC taxonomy: `README.md`, `methodology.md`, `glossary.md`, `adr/` (`GRO-ADR-NNN`), `constraints/`, `functional-requirements/` (`GRO-FR-NNN`), `technical-design/`, `diagrams/` (PlantUML `.puml`), and `external/` (with provenance boundary and `README.md`).
   - Standardize diagrams on **PlantUML** (`.puml` in `docs/diagrams/` for shared/C4 views; inline `plantuml` fenced blocks only for single-doc topics), migrating existing Mermaid diagrams in promoted docs.
   - Migrate and re-home existing `wiki/` engineering content into `docs/`:
     - `wiki/adr/` → `docs/adr/` (assigning `GRO-ADR-NNN` identifiers and supersede-in-place log in `docs/adr/README.md`).
     - `wiki/technical-design/` → `docs/technical-design/` (verified against current code with `file:line` citations).
     - System constraints/invariants from `wiki/architecture/` and `wiki/rules/` → `docs/constraints/`.
     - Implemented capabilities and valid active `planning/tickets/user-stories/` (`US-*`) behaviours → `docs/functional-requirements/` (`GRO-FR-NNN`).
     - Shared architectural views (`system-overview`, dev-vs-prod runtime views) → `docs/diagrams/` (`.puml`).
   - Fix the source bundle's own minor path mismatch (`docs/architecture/...` vs `docs/...`) inside `docs/methodology.md`.
3. **External-Facing Guides (`wiki/` + `deploy/` + `CHANGELOG.md`):**
   - Establish a clean audience boundary: `docs/` holds internal engineering truth; `wiki/` holds **strictly external-facing guides** (`wiki/README.md`, `wiki/user-guide/app-features.md`, `wiki/deployment/self-hosting.md`, or flattened `wiki/` external index).
   - Include a `wiki/` impact row in `docs-promote` so user-facing UI flows and self-hosting/Docker changes stay current automatically.
   - Move homelab-specific `wiki/deployment/deployment-model.md` to `deploy/` and retire `wiki/deployment/devops-philosophy.md` (folding factual container/dev-split views and quality gates into `docs/`).
   - Fix known factual drift in `wiki/user-guide/app-features.md` (Phase 4 offline shopping status, non-Google OIDC support) and `wiki/deployment/self-hosting.md` (broken `../rules/auth.md` link).
   - Preserve `planning/releases/RELEASE_NOTES_1.0.0.md` in root `CHANGELOG.md`.
4. **Task Workspaces & Backlog (`specs/` + retire `planning/`):**
   - Create `specs/README.md` defining `specs/<YYYYMMDD>-<slug>/` (`spec.md`, `plan.md`, `code-review.md`, optional `design-*.md` / `doc-ex-handoff.md`).
   - Move `planning/tickets/BACKLOG.md` (preserving `GROCERUN-65B..48` programme sequence and unstarted items) to `specs/BACKLOG.md`.
   - Seed queued starter `spec.md` drafts for the two detailed unstarted specs (`GROCERUN-65B` durable revocation teardown and `GROCERUN-32` notification data model) linked from `specs/BACKLOG.md`.
   - Retire and remove `planning/`, `wiki/rules/`, `wiki/development/`, and `wiki/architecture/` from HEAD (git history retains them).

## Out of scope

- Any changes to application runtime code or tests (`apps/web/`, `apps/server/`, `apps/_shared/dtos/`, `apps/e2e/`, `Dockerfile`, CI workflows).
- Implementing `GROCERUN-65B`, `GROCERUN-32`, or any product feature/bug fix.
- Modifying user-global OpenCode files outside the repository (`~/.config/opencode/`).
- Importing external docs beyond scaffolding `docs/external/README.md` (and `grocerun-jee` boundary notes only if needed; left empty/ready unless imported later).
- Pushing or merging branches to `origin/main`.

## Affected areas (initial guess — verified in Step 2)

- `AGENTS.md`, `.opencode/` (skills, commands, config)
- `docs/` (new root), `specs/` (new root), `wiki/` (trimmed to external-only), `deploy/`, `CHANGELOG.md`
- `planning/` (deleted once migrated), `apps/*/README.md` (links pointing to `wiki/`/`docs/`)

## Acceptance criteria

- **AC-001**: Given the repository root after cutover, when inspecting documentation and workflow roots, then `docs/` contains the complete SDDLC taxonomy (`README.md`, `methodology.md`, `glossary.md`, `adr/`, `constraints/`, `functional-requirements/`, `technical-design/`, `diagrams/`, `external/`), `specs/` contains `README.md`, `BACKLOG.md`, and this task's workspace (`specs/20261123-adopt-sddlc-workflow/`), and `planning/`, `wiki/rules/`, `wiki/development/`, and `wiki/architecture/` no longer exist in git HEAD.
- **AC-002**: Given the audience boundary between `docs/` and `wiki/`, when inspecting `wiki/`, `AGENTS.md`, and `docs/README.md`, then `wiki/` contains only external-facing end-user and self-hosting guides (`app-features.md` and `self-hosting.md` with their stale Phase 4 / Google-only / broken `../rules/auth.md` claims fixed), homelab-specific `deployment-model.md` lives under `deploy/`, and `docs-promote` explicitly checks `wiki/` impact on user-visible or Docker/env changes.
- **AC-003**: Given Grocerun's OpenCode V2 harness under `.opencode/` and `AGENTS.md`, when inspecting skills and agent routing, then all SDDLC step/support skills exist in `.opencode/skills/`, obsolete `grocerun-*` skills and `.opencode/commands/grocerun-*.md` are removed, all references to Claude Code (`.claude/`, `CLAUDE.md`, `AskUserQuestion`, `WebFetch`), Jira/Confluence MCP, and Java/Spring/Kafka/MockMvc/Liquibase/Testcontainers are replaced with OpenCode V2 tools, `oh-my-opencode-slim` agents (`@explorer`, `@librarian`, `@fixer`, `@oracle`, `@designer`), and Grocerun's TypeScript/React/RxDB/NestJS/Prisma/Vitest/Playwright stack.
- **AC-004**: Given Grocerun's UI/UX needs, when inspecting `docs/methodology.md` and the workflow skills (`refine-plan`, `implement`, `impl-review`), then `@designer` is explicitly integrated for tasks touching `apps/web/src/features/` or `components/` (layout/UX review and UI implementation) alongside `@fixer` (headless/backend/wiring slices).
- **AC-005**: Given `.opencode/skills/coding-standards/`, when inspecting the dispatcher (`SKILL.md`) and track files (`A`–`H`), then every rule reflects Grocerun's actual architecture and stack conventions (error handling, RxDB sync & concurrency, Prisma/SQLite & Dexie persistence, shared Zod DTOs & REST, React 19 / TanStack Router / Tailwind UI, `oidc-spa` & household auth, monorepo boundaries & CI gates, collaborative shopping domain model) and legacy `wiki/rules/` invariants are preserved without retaining obsolete claims.
- **AC-006**: Given `docs/adr/`, `docs/constraints/`, `docs/functional-requirements/`, `docs/technical-design/`, and `docs/diagrams/`, when inspecting migrated records, then authored ADRs carry `GRO-ADR-NNN` keys with a supersede-in-place log in `docs/adr/README.md`, functional requirements carry `GRO-FR-NNN` keys capturing live + active `US-*` capabilities, technical designs cite actual `file:line` locations, and all diagrams in `docs/` use PlantUML syntax (`.puml` in `docs/diagrams/` for shared/C4 views).
- **AC-007**: Given `planning/` retirement, when inspecting `specs/BACKLOG.md`, `specs/20261123-*`, and `CHANGELOG.md`, then all unstarted backlog items and `GROCERUN-65B..48` programme ordering are preserved in `specs/BACKLOG.md`, starter `spec.md` drafts exist for `GROCERUN-65B` and `GROCERUN-32` (`notification-data-model`), and `RELEASE_NOTES_1.0.0.md` content is preserved in `CHANGELOG.md`.
- **AC-008**: Given all Markdown files across `docs/`, `specs/`, `wiki/`, `deploy/`, `apps/`, `.opencode/`, `AGENTS.md`, and `CHANGELOG.md`, when running a relative-link check and legacy-term check, then zero broken internal Markdown links exist and zero active references to deleted paths (`planning/`, `wiki/rules/`, `wiki/architecture/`, `wiki/development/`, `grocerun-*` commands/skills) remain.
- **AC-009**: Given the workspace build and test suite after cutover, when running `npm test`, `npm run typecheck`, and `npm run lint`, then all existing checks pass with zero regressions.

## Edge cases

- **EC-001**: *Subagent behavior in OpenCode vs Claude Code:* In `oh-my-opencode-slim`, built-in agents (`@oracle`, `@fixer`, `@explorer`, `@librarian`, `@designer`) have system-defined tool permissions; `.opencode/` instructions must enforce read-only / no-commit / no-`specs/`-edit rules cleanly without breaking OpenCode V2 schema or requiring unavailable Claude Code features.
- **EC-002**: *Existing `apps/*/README.md` or `deploy/` cross-links:* Package READMEs (`apps/web/README.md`, `apps/e2e/README.md`, `deploy/docker-compose.authentik.yml`) currently link into `wiki/adr/`, `wiki/rules/`, `wiki/user-guide/`, or `wiki/deployment/`; all inbound links must be updated to the new `docs/` or `wiki/` targets.
- **EC-003**: *PlantUML migration fidelity:* Converting Mermaid diagrams from `wiki/` into `.puml` under `docs/diagrams/` (and inline `plantuml` blocks in single-owner technical designs) must preserve all actors, states, and transitions without leaving orphan Mermaid blocks in `docs/` (external `wiki/` may keep GitHub-renderable Mermaid).
- **EC-004**: *Active `GROCERUN-65B` and `GROCERUN-32` seed specs:* Because neither ticket has gone through Step 1 `grilling` yet, their seeded `spec.md` files must be marked `Status: Draft (ungrilled — run refine-spec before planning)` so future agents don't mistake them for Clarity-gated specs.
- **EC-005**: *Step 3 & Step 4 execution of this meta-task itself:* This migration touches only Markdown/JSON/PlantUML workflow and doc files (no application source code); Step 2 (`refine-plan`) must define the exact verification seams (link/grep validator, PlantUML syntax check if tooling exists or structural validation, OpenCode skill/config schema sanity, and existing `npm test`/`typecheck`/`lint`) cleanly without inventing fake unit tests.

## Open questions

None — all scope and boundary questions resolved.
