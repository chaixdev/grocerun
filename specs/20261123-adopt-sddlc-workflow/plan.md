# Plan: Adopt SDDLC Workflow and Documentation Taxonomy

> Step 2 of the dev mini-cycle. Solution space exploration → chosen approach → adversarial review.

**Slug:** `20261123-adopt-sddlc-workflow` **Last updated:** 2026-11-23 **Status:** PLANNED

---

## What This Document Answers

- Which areas does this actually affect (verified against the repo, not guessed)?
- What are the viable approaches and their trade-offs?
- Which approach did we choose and why?
- How does the chosen approach work (harness, `docs/` taxonomy, `wiki/` boundary, `specs/`, PlantUML, test strategy)?
- What ordered slices will this land as, and how is each one verified?
- What pushback came from adversarial review and what changed?

## What's Out of Scope (Deferred)

- **Code correctness in `apps/`** — no runtime code or app tests are changed
- **Modifying `~/.config/opencode/`** — user-global config stays untouched (any global `oh-my-opencode-slim.jsonc` `permission.task` addition for the 3 custom reviewer subagents is an optional user follow-up)
- **Code review of the cutover** — Step 4 (`code-review.md`)

---

## Exploration

Recon verified every `spec.md` affected area (`AGENTS.md`, `.opencode/`, `opencode.json`, `wiki/`, `planning/`, `deploy/`, `apps/web/README.md`, `apps/e2e/README.md`, `.github/workflows/`) and surfaced five concrete facts:

1. **`opencode.json` already exists (tracked in git)** with `git push*` and `git remote set-url *` denied, `"git-master": "deny"`, and a stale `planning/**` `external_directory` entry (`opencode.json:1-16`).
2. **`.opencode/` currently holds** 15 skills (`14` `grocerun-*` + `repo-dev-commands`), 8 commands (`grocerun-*.md`), and gitignored runtime logs/vendored `node_modules/`.
3. **CI truth (`.github/workflows/test.yml:10-35`):** Single `test` job runs `prisma generate`, `npm run lint`, and `npm test` (`turbo test`: `@grocerun/dto`, `grocerun-server`, `grocerun-web`). Root `package.json:10-17` also defines `typecheck` and `build`. **Playwright E2E (`apps/e2e/package.json:3`) does not run in CI** — it is local-only and requires `npm run dev` first.
4. **Diagram inventory & tooling:** `wiki/` contains **53 Mermaid blocks** (`39` in `technical-design/`, `8` in `architecture/`, `2` in `deployment/`, `0` in `adr/` — plus duplicate/broken citations in `wiki/technical-design/` discovered during recon, e.g., `apps/server/src/shared/auth-guard.ts`, `apps/web/test/core/rxdb/*`, `apps/e2e/tests/sync-*.spec.ts`, `apps/_shared/dtos/src/__tests__/`). `plantuml`, `dot`, and `mmdc` CLIs are **not installed** locally.
5. **Additional `planning/tickets/` items discovered:** `forgejo-migration.md` (infrastructure backlog item), `GROCERUN-14-photo-field-on-items.md`, `item-ordering.md`, and `product-evolution-spec.md` (alongside `US-01..US-10`, `BACKLOG.md`, `grocerun-65b-durable-revocation-teardown.md`, `notification-data-model.md`, `architecture-simplification-implementation-path.md`, `PROJECT-STATUS.md`, `planning/brainstorm/*`, and `planning/releases/RELEASE_NOTES_1.0.0.md`).

### Prior Art in SDDLC Bundle (`/tmp/.../sddlc`)

- 15 skills + 3 templates (`spec-template.md`, `plan-template.md`, `code-review-template.md`) + 8 coding-standards tracks (`EH`, `CONC`, `DATA`, `REST`, `EVT`, `SECOBS`, `STR`, `DOM`).
- 7 `.claude/agents/*.md` (`explorer`, `librarian`, `coder`, `expert`, `plan-reviewer`, `code-reviewer`, `docs-reviewer`).
- Canonical `docs/` kinds (`adr/`, `constraints/`, `functional-requirements/`, `technical-design/`, `diagrams/`, `external/`, `glossary.md`, `methodology.md`) and `specs/<YYYYMMDD>-<slug>/`.
- Known bundle discrepancies to fix on port: `docs/methodology.md:280-286` references `docs/architecture/...` instead of `docs/...`; `spec-template.md` lacks the `Affected areas` section mentioned in `refine-spec/SKILL.md:20`; `plan-review/SKILL.md:6` header says `# Deep Review`; `rest-api.md:18` & `security-observability.md:27` duplicate a clause.

---

## Problem Statement

Replace Grocerun's outdated `.opencode/` harness, `AGENTS.md`, `wiki/`, and `planning/` layout wholesale with an OpenCode V2-native SDDLC workflow (`docs/` + `specs/` + `.opencode/` + external-only `wiki/`), adapted to Grocerun's TypeScript/React/RxDB/NestJS/Prisma/SQLite stack, `@designer` UI lane, PlantUML diagram standard, and self-hosted/end-user documentation boundaries — with zero broken links, zero stale code citations, and zero leftover Claude/Java/Work artifacts.

---

## Alternatives Considered

### Subagent Mapping (`oh-my-opencode-slim` vs Custom `.opencode/agents/`)

- **Option A — Pure `omo-slim` roster (`@explorer`, `@librarian`, `@fixer`, `@designer`, `@oracle`):** Zero `.opencode/agents/` files; `@oracle` acts as `expert`, `plan-reviewer`, `code-reviewer`, and `docs-reviewer`.
  - *Pros:* Works immediately with global `oh-my-opencode-slim.jsonc` (`permission.task` allowlist).
  - *Cons:* Loses dedicated, narrow reviewer personas and OpenCode V2 per-agent read-only permission boundaries.
- **Option B — Hybrid (`omo-slim` core 5 + 3 new `.opencode/agents/*.md` reviewers):** Keep `@explorer`, `@librarian`, `@fixer` (coder), `@designer` (UI/UX), and `@oracle` (expert), and port the 3 dedicated read-only SDDLC reviewer subagents to `.opencode/agents/{plan-reviewer,code-reviewer,docs-reviewer}.md` (OpenCode V2 `mode: subagent`, `permissions` denying `edit`/`shell`), with `@oracle` documented as fallback if a user's `omo-slim` `permission.task` denies custom subagent IDs.
  - *Pros:* Preserves fresh-context independent reviewer separation from SDDLC while honoring the existing `omo-slim` core roster and working safely out of the box.
  - *Cons:* Requires either adding `plan-reviewer`/`code-reviewer`/`docs-reviewer` to global `oh-my-opencode-slim.jsonc` `permission.task` or using the `@oracle` fallback when `omo-slim` restricts `subagent` IDs.

### ADR Naming & Coding-Standards Tagging

- **ADR filenames:** Rename `001-*.md`..`010-*.md` (`005b`) → `gro-adr-001-*.md`..`gro-adr-010-*.md` (`gro-adr-005b-*.md`) to match SDDLC (`bto-adr-NNN-*.md`) 1:1 (vs. keeping bare `001-*.md` filenames).
- **Coding-standards rule IDs:** Use stable track tags (`ERR-NN`, `SYNC-NN`, `DATA-NN`, `API-NN`, `UI-NN`, `SEC-NN`, `STR-NN`, `DOM-NN`) for exact citation in plans and code reviews (vs. unnumbered bullets).

---

## Chosen Approach

**Option:** Hybrid OpenCode V2 SDDLC (`omo-slim` core 5 + `.opencode/agents/{plan-reviewer,code-reviewer,docs-reviewer}.md`), `gro-adr-NNN-*.md` filenames, tagged 8-track `coding-standards/`, and PlantUML diagrams across `docs/`.

### Design

```plantuml
@startuml
left to right direction
package "OpenCode V2 Runtime (.opencode/ + AGENTS.md)" {
  [AGENTS.md + opencode.json]
  [14 SDDLC Skills + grilling]
  [coding-standards (8 tracks A-H)]
  [agents: plan-reviewer, code-reviewer, docs-reviewer]
}

package "Engineering Truth (docs/)" {
  [README.md + methodology.md + glossary.md]
  [adr/ (GRO-ADR-001..010)]
  [constraints/]
  [functional-requirements/ (GRO-FR-NNN)]
  [technical-design/ (8 docs, file:line)]
  [diagrams/ (.puml)]
  [external/ (README.md)]
}

package "Task Workspaces (specs/)" {
  [README.md + BACKLOG.md]
  [20261123-adopt-sddlc-workflow/]
  [20261123-grocerun-65b-durable-revocation-teardown/ (draft)]
  [20261123-grocerun-32-notification-data-model/ (draft)]
}

package "External Guides (wiki/) & Ops (deploy/)" {
  [wiki/app-features.md + self-hosting.md]
  [deploy/deployment-model.md]
  [CHANGELOG.md]
}

[14 SDDLC Skills + grilling] --> [Engineering Truth (docs/)] : Step 5 docs-promote
[14 SDDLC Skills + grilling] --> [External Guides (wiki/) & Ops (deploy/)] : Step 5 UI/deploy check
[14 SDDLC Skills + grilling] --> [Task Workspaces (specs/)] : Steps 1-4 artefacts
@enduml
```

#### Key Translation Rules

1. **OpenCode V2 Tool & Agent Mapping:**
   - `AskUserQuestion` → `question`; `Agent(..., subagent_type)` → `subagent(..., agent)`; `WebFetch`/`WebSearch` → `webfetch`/`websearch` (`@librarian`); `CLAUDE.md` → `AGENTS.md`; `.claude/` → `.opencode/`.
   - **Subagent Roster:**
     - `@explorer` — Step 2–4 local codebase/`docs/` recon (forbidden in Step 1).
     - `@librarian` — External docs/library research (`context7`, `gh_grep`, `webfetch`, `websearch`).
     - `@fixer` — Step 3–4 headless/backend/sync/test-first slice & fix execution.
     - `@designer` — Step 2 UI/UX consultation & Step 3–4 frontend/UI/responsive slice execution (`apps/web/src/features/`, `components/`).
     - `@oracle` — Deep analysis, hypothesis validation, architectural trade-offs, mandatory 2-failure escalation (and fallback for `plan-reviewer` / `code-reviewer` / `docs-reviewer` if `omo-slim` `permission.task` restricts custom agent IDs).
     - `.opencode/agents/{plan-reviewer,code-reviewer,docs-reviewer}.md` — OpenCode V2 `mode: subagent` read-only reviewers (`edit: deny`, `shell: deny`).
   - **`opencode.json`:** Update `permission.external_directory` (drop stale `planning/**`), retain `"git push*": "deny"`, `"git remote set-url *": "deny"`, `"git-master": "deny"`, and allow `subagent` for `plan-reviewer`, `code-reviewer`, `docs-reviewer`.
   - **Commit style:** Port `<phase>: <summary>` (`spec:`, `plan:`, `impl:`, `review:`, `docs:`, `process:`), dropping corporate 1Password `op-ssh-sign` / Jira-key rules while keeping commit authorization boundaries.

2. **Grocerun Coding Standards (8 Tracks, `A`–`H`):**
   - **Track A (`error-handling.md`, `ERR-01..`):** NestJS `HttpException` hierarchy, structured error codes, RxDB push handlers returning typed conflict docs (never throwing), React async 3-state UI + `onError` toast/error boundaries, fire-and-forget `.catch()` warning logs.
   - **Track B (`sync-concurrency.md`, `SYNC-01..`):** Local-first `item`/`listItem` vs server-authoritative `section`/`list`/`store`/`household`, `(updatedAt, id)` checkpoint pagination, server-authoritative timestamps (`GROCERUN-63`), 15-day tombstone window + forced rebase (`GROCERUN-68`), explicit per-collection `startXReplication`/`resyncX` (no factory), SSE + polling fallback, idempotency.
   - **Track C (`data-persistence.md`, `DATA-01..`):** Prisma `deleted: false` on all domain queries (`Invitation` excluded), explicit `select`/`include`, interactive `$transaction` + `CascadeSoftDelete` child-before-parent order (`ListItem → List → Item → Section → Store → Household`), restore-on-create, String enums, additive migrations, RxDB `newLocalId()` `cuid2` + account-scoped `grocerun-{accountKey}-v9` (`GROCERUN-62`).
   - **Track D (`rest-api-dtos.md`, `API-01..`):** Single source Zod schemas in `apps/_shared/dtos/src/index.ts`, `createZodDto` + global `ZodValidationPipe`, REST returns entity or `void` (avoid `{ success: true }` legacy anti-pattern), explicit pagination/bounds.
   - **Track E (`react-ui.md`, `UI-01..`):** React 19 + TanStack Router (`routes/`), `useRxQuery` + `useRxMutation` + REST `useMutation` (no React Query), React Hook Form + Zod, Tailwind + `components/ui/` shadcn primitives, mobile-first 44x44px hit targets, 3-state async rendering, `@designer` handoff preservation.
   - **Track F (`security-auth.md`, `SEC-01..`):** `oidc-spa` single instance, Google PKCE client-secret/ID-token exception vs standard OIDC PKCE, `@/core/auth` public barrel (`useAuth()`, `requireAuth()`, `session.ts` — never direct `useOidc()`), memory primary token + bounded 60s-skew/30s-logout-block `token-cache.ts`, SSE `?token=` query exception, `AuthGuard` + `AccessService` 403-not-404, structured NestJS JSON logging without tokens/PII.
   - **Track G (`structure-quality.md`, `STR-01..`):** Strict monorepo boundaries (`web`/`server`/`e2e` never cross-import; shared DTOs via `@grocerun/dto`), `strict: true`, no `any`, ESLint (`max-warnings 0`, `no-console` error on server), bundle-size discipline, CI checks (`lint`, `typecheck`, `test`, `build`).
   - **Track H (`domain-modeling.md`, `DOM-01..`):** `Household` collaboration boundary, `Store`-scoped `Section` & `Item`, collaborative `PLANNING → SHOPPING → COMPLETED` state machine (`COMPLETED` immutable, one active list per store), `Invitation` status lifecycle (`ACTIVE/COMPLETED/EXPIRED/REVOKED`).

3. **Grocerun `test-design` Adaptation:**
   - Replace Java/Spring seams with Grocerun seams:
     - **Pure unit (Vitest Node):** Zod DTOs, pure domain/sync helpers (`apps/_shared/dtos`, `apps/server/src/shared/`, `apps/web/src/core/`). CI job: `test` (`npm test`).
     - **Server integration (Vitest + Supertest + real SQLite via `createTestApp` & `makeTestToken()`):** Controllers, Prisma `$transaction`/cascades, sync pull/push handlers, 403 household isolation. Never mock Prisma or `AuthGuard`. CI job: `test`.
     - **Web component/hook (Vitest + Testing Library + `userEvent` in jsdom):** Optimistic RxDB UI, RHF+Zod validation, 3-state async UI (no snapshots). CI job: `test`.
     - **Playwright journey (`apps/e2e/tests/`, Chromium):** Critical composed/offline/multi-account flows using `data-testid` + API-seeded fixtures (no `waitForTimeout`, no conditional guards). **Marked explicitly as local-only (`npm run e2e:run -w e2e`)** since `.github/workflows/test.yml` does not run Playwright.

4. **Documentation Promotion & External `wiki/` Boundary:**
   - `docs/` holds all engineering truth (`README.md`, `methodology.md`, `glossary.md`, `adr/`, `constraints/`, `functional-requirements/`, `technical-design/`, `diagrams/`, `external/`).
   - `wiki/` holds strictly external-facing guides (`wiki/README.md`, `wiki/user-guide/app-features.md`, `wiki/deployment/self-hosting.md`), updated via an explicit `wiki/` impact row in `docs-promote` when user-visible UI or Docker/env setup changes.
   - `wiki/deployment/deployment-model.md` moves to `deploy/deployment-model.md`; `planning/releases/RELEASE_NOTES_1.0.0.md` moves to `CHANGELOG.md`; `planning/tickets/BACKLOG.md` moves to `specs/BACKLOG.md` (with `forgejo-migration.md`, `item-ordering.md`, and `GROCERUN-14` indexed); `GROCERUN-65B` and `GROCERUN-32` seed `specs/20261123-grocerun-65b-durable-revocation-teardown/spec.md` and `specs/20261123-grocerun-32-notification-data-model/spec.md` marked `Draft (ungrilled)`.
   - All 53 Mermaid blocks across migrated `wiki/` docs are converted to PlantUML (shared/C4/ER views in `docs/diagrams/*.puml`; single-doc flows as inline ```` ```plantuml ```` fences). Stale `file:line` citations in `wiki/technical-design/` are corrected against live paths from recon.

### Affected Interfaces

- Repository workflow/config files (`AGENTS.md`, `opencode.json`, `.opencode/**`)
- Documentation trees (`docs/**`, `specs/**`, `wiki/**`, `deploy/**`, `CHANGELOG.md`, `apps/web/README.md`, `apps/e2e/README.md`)
- Deletion of `planning/**`, `wiki/rules/**`, `wiki/architecture/**`, `wiki/development/**`, `wiki/deployment/devops-philosophy.md`, old `.opencode/commands/*` and `.opencode/skills/grocerun-*`

### Test Design

**Level decisions.** Because this task changes only Markdown, JSON, and PlantUML files (no TypeScript runtime code), behavior is verified at two levels:
1. **Deterministic structural/script checks (local CLI verification):** Python/Node validation across all touched Markdown, JSON, and `.puml` files — verifying link integrity, absence of retired paths and legacy Claude/Java terms, PlantUML block pairing & zero Mermaid in `docs/`, and OpenCode V2 JSON/frontmatter validity. Not in `.github/workflows/test.yml` (documented as slice verification evidence).
2. **Existing CI `test` job equivalence (`npm run lint && npm run typecheck && npm test`):** Confirms zero regressions across `@grocerun/dto`, `grocerun-server`, and `grocerun-web` (runs in `.github/workflows/test.yml` `test` job).

**Behaviour list per slice.**

| Slice | ID | Behaviour (AC/EC) | Seam | Level | Fails when / who notices | Runs in | Test (filled in at step 3) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1.1 | `opencode.json` + `.opencode/agents/*.md` + `.opencode/skills/*` parse cleanly, preserve `git push`/`remote` deny rules, have zero `planning/`/`grocerun-*`/`.claude/`/`CLAUDE.md`/`AskUserQuestion`/Java-stack leaks, and remove old skills/commands (AC-003, AC-004, AC-005, EC-001) | `.opencode/` + `opencode.json` + `AGENTS.md` | Structural validator script (JSON + frontmatter + grep) | Invalid JSON/frontmatter, broken agent permissions, or leftover Claude/Java/legacy references confuse OpenCode agents | Local script | `Slice 1 validator (JSON + frontmatter + 0 leaks)` |
| 2 | 2.1 | `docs/` foundation (`README.md`, `methodology.md`, `glossary.md`, `external/README.md`), `diagrams/*.puml`, `constraints/*.md`, and `adr/` (`gro-adr-001..010` + `005b`) follow SDDLC formats, contain `0` Mermaid blocks, balanced PlantUML, and `0` `docs/architecture/` mistakes (AC-001, AC-006, EC-003) | `docs/` tree | Structural validator script (PlantUML pairing + schema + grep) | Missing SDDLC folder, unclosed `@startuml`, leftover Mermaid, or broken `GRO-ADR` log breaks Step 2/5 navigation | Local script | `Slice 2 validator (0 Mermaid, balanced PlantUML, 11 ADRs)` |
| 3 | 3.1 | `docs/functional-requirements/` (`GRO-FR-NNN`) and `docs/technical-design/` (`8` docs) contain valid PlantUML, `0` Mermaid, and every cited repo path resolves to a real file in `apps/` (AC-006, AC-008, EC-003) | `docs/functional-requirements/` + `docs/technical-design/` + `apps/` | Structural validator script (citation path check + PlantUML + grep) | Dead `file:line` citations (e.g. `auth-guard.ts`, `apps/web/test/...`) mislead coding agents during Step 2/3 | Local script | `Slice 3 validator (0 Mermaid, 0 missing apps/ paths, 0 broken links)` |
| 4 | 4.1 | `wiki/` contains only external guides (stale Phase 4/OIDC/link claims fixed), `deploy/deployment-model.md` & `CHANGELOG.md` exist, `specs/BACKLOG.md` & ungrilled `65B`/`32` drafts exist, `planning/` + retired `wiki/` subdirs are deleted, `0` broken Markdown links exist across the entire repo, and CI checks pass (AC-001, AC-002, AC-007, AC-008, AC-009, EC-002, EC-004, EC-005) | Full repo (`docs/`, `specs/`, `wiki/`, `deploy/`, `apps/`, `AGENTS.md`, `CHANGELOG.md`) | Link/grep validator + `npm run lint && npm run typecheck && npm test` | Dangling `wiki/`/`planning/` links, missing backlog/seed specs, or broken workspace lint/typecheck/tests | Local script + CI `test` job (`lint`/`typecheck`/`test`) | `Slice 4 validator (0 broken links, 0 leaks) + npm run lint/typecheck/test (315 tests)` |

**Hard cases and harness.** No runtime concurrency/clock code in scope. Hardest failure mode is silent broken file citations (`wiki/technical-design/` had 10+ dead paths!) or leftover Mermaid/Claude/Java terms; checked deterministically via Python AST/regex path-existence and link-resolution verification across all repo Markdown files.

**Existing test impact.** None deleted or altered (`apps/` tests untouched).

**Exempt from red-first.** This entire task is documentation, workflow skills, JSON config, and `.puml` diagrams (no production code). Per `test-design` rules, the structural validator script (run before vs. after each slice, verifying failing conditions disappear) plus `npm run lint && npm run typecheck && npm test` stand in as slice verification evidence.

---

## Delivery Slices

Floor, not a contract — Step 3 executes slices 1–4 in order, reconciling `spec.md` and filling verification checks into `plan.md`.

| # | Slice | Intent | Touches | Done when |
| --- | --- | --- | --- | --- |
| 1 | `OpenCode V2 SDDLC harness` | Install SDDLC skills (incl. 8-track Grocerun `coding-standards` & stack-adapted `test-design`), 3 read-only reviewer agents, `AGENTS.md`, `opencode.json` update, and remove old `grocerun-*` skills/commands | `AGENTS.md`, `opencode.json`, `.opencode/agents/*`, `.opencode/skills/*`, delete `.opencode/commands/*` & old `.opencode/skills/grocerun-*` + `repo-dev-commands` | Behaviour `1.1` passes (valid JSON/frontmatter, 0 legacy/Claude/Java leaks, push/remote deny preserved) |
| 2 | `docs/ foundation, diagrams, constraints & ADRs` | Create `docs/{README,methodology,glossary}.md`, `external/README.md`, shared PlantUML `.puml` diagrams, `docs/constraints/`, and migrated `docs/adr/gro-adr-001..010` (`005b`) with log | `docs/README.md`, `docs/methodology.md`, `docs/glossary.md`, `docs/diagrams/*`, `docs/constraints/*`, `docs/adr/*`, `docs/external/README.md` | Behaviour `2.1` passes (all SDDLC dirs present, balanced PlantUML, 0 Mermaid, `GRO-ADR` log complete) |
| 3 | `Functional requirements & technical designs` | Promote `GRO-FR-NNN` requirements (`US-*` + live features + `product-evolution-spec.md`) and migrate all 8 `technical-design/` docs with PlantUML diagrams and verified live `apps/` citations | `docs/functional-requirements/*`, `docs/technical-design/*` | Behaviour `3.1` passes (0 Mermaid, balanced PlantUML, 100% cited `apps/` paths exist on disk) |
| 4 | `External wiki/, deploy/, CHANGELOG, specs/ & cutover cleanup` | Trim `wiki/` to external-only (fixing stale claims), move `deployment-model.md` → `deploy/`, create `CHANGELOG.md`, `specs/README.md`, `specs/BACKLOG.md`, seed ungrilled `65B`/`32` drafts, update `apps/*/README.md` & `deploy/docker-compose.authentik.yml`, and `git rm` retired `planning/` & `wiki/{rules,architecture,development,deployment/devops-philosophy.md}` | `wiki/**`, `deploy/**`, `CHANGELOG.md`, `specs/**`, `apps/*/README.md`, delete `planning/**` & retired `wiki/**` | Behaviour `4.1` passes (`0` broken links across repo, `0` legacy path refs, `lint` + `typecheck` + `test` green) |

---

## Adversarial Review Outcome

- **Concern raised:** Global `~/.config/opencode/oh-my-opencode-slim.jsonc` restricts `orchestrator.permission.task` to `explorer`, `librarian`, `oracle`, `designer`, `fixer`, and `spec.md` puts `~/.config/opencode/` out of scope. If `.opencode/agents/{plan-reviewer,code-reviewer,docs-reviewer}.md` are added, could agents fail to spawn them? → **Resolution:** Keep the 3 `.opencode/agents/*.md` definitions with OpenCode V2 `permissions` (`edit: deny`, `shell: deny`) + update project `opencode.json` to allow them, AND explicitly document `@oracle` (loaded with `plan-review` / `impl-review` / `docs-review`) as the built-in fallback in `.opencode/skills/orchestrator/SKILL.md`.
- **Concern raised:** Converting 53 Mermaid blocks to PlantUML without a local `plantuml` binary risks syntax typos going unnoticed. → **Resolution:** Author diagrams cleanly using standard PlantUML syntax verified structurally (`@startuml`/`@enduml`, paired blocks, no stray `mermaid` fences in `docs/`), and leave external `wiki/` guides using Mermaid where GitHub renders them natively.
- **Concern raised:** `wiki/technical-design/` currently contains 10+ dead `file:line` citations (`auth-guard.ts`, `apps/web/test/core/rxdb/*`, etc.). → **Resolution:** Added an explicit path-existence verification step to Slice 3 (`Behaviour 3.1`) using the verified paths from Step 2 recon.

## Open Questions

None — all design, slice, and verification decisions resolved.
