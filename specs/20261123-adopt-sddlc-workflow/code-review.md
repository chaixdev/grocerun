# Code Review: Adopt SDDLC Workflow and Documentation Taxonomy

> Step 4 of the dev mini-cycle. Agentic review findings, evolved in place as each finding is resolved — not a point-in-time snapshot. See `docs/methodology.md` Step 4 and `impl-review`'s Fix Mini-Cycle.

**Slug:** `20261123-adopt-sddlc-workflow` | **Reviewed:** 2026-11-23 | **Base → Head:** `c5c088b~1..58fb2d4` | **Status:** ALL DISPOSITIONED

---

## Summary & Verdict

The wholesale SDDLC cutover cleanly replaced Grocerun's 15 legacy skills, 8 slash commands, `planning/`, and stale `wiki/` engineering directories with OpenCode V2 SDDLC skills, 3 read-only reviewer agents, Grocerun-tailored 8-track `coding-standards/`, `docs/` (`adr/`, `constraints/`, `functional-requirements/`, `technical-design/`, `diagrams/`, `external/`, `glossary.md`, `methodology.md`), external-only `wiki/`, `specs/` + `BACKLOG.md`, `deploy/deployment-model.md`, and `CHANGELOG.md`. Two fresh-context `code-reviewer` runs (Track G harness/scope + Track Docs/T) identified broken PlantUML quoting/aliases in `docs/technical-design/`, factual contradictions against live `GROCERUN-39/61/62/63/68` code, obsolete Next.js/Postgres/`VALIDATION-TEST.md` leftovers, minor `wiki/` tone/date leaks, and minor `opencode.json` / `coding-standards` wording issues. All findings were approved (`fix all!`), resolved in atomic `review:` commits, and verified green. Verdict: **Approve**.

## Verification / Done Gate

- **Fast / structural gate:** Strict Python validator checking PlantUML syntax (no escaped/double quotes, no Mermaid `and` / `-- text -->`, all package component aliases declared), zero stale engineering terms across `docs/` technical specs, zero legacy Claude/Java/Jira leaks, and `0` broken Markdown links across `docs/`, `specs/`, `wiki/`, `deploy/`, `apps/`, and `.opencode/`.
- **Full / CI gate:** `npm run lint && npm run typecheck && npm test` (`@grocerun/dto` 52 + `grocerun-server` 153 + `grocerun-web` 110 = 315 passed; Playwright `npm run e2e:run -w e2e` is local-only).

## Priority Action Items (Triage Manifest)

| ID | Severity | Scope | Location | Summary | Disposition |
|---|---|---|---|---|---|
| H-1 | HIGH | `docs` | `docs/technical-design/*.md` | Broken PlantUML syntax (`\"` / `""` quotes, `par ... and`, undefined package component aliases) | FIXED |
| H-2 | HIGH | `docs` | `docs/technical-design/{rxdb-sync-protocol,offline-persistence}.md` | Pre-`GROCERUN-61/62/63` claims (client `updatedAt` pin, `{ conflicts }`, `25s` heartbeat, `batchSize+1`, v0 schema, shifted `database.ts` lines, nonexistent debug hooks) | FIXED |
| H-3 | HIGH | `docs` | `docs/{glossary,constraints/local-first-and-sync,adr/README,adr/gro-adr-007}.md` | `15`-day tombstone retention vs `TOMBSTONE_WINDOW_MS = 30d` in `sync-helpers.ts:4` | FIXED |
| H-4 | HIGH | `docs` | `docs/technical-design/auth-restoration.md` | Pre-`GROCERUN-39` Google-only auth, dead `shouldRetry` / `__root.tsx:160-162`, stale `token-cache.test.ts` status | FIXED |
| H-5 | HIGH | `docs` | `docs/technical-design/{soft-delete-cascade,household-invitation-lifecycle,shopping-list-state-machine}.md`, `docs/functional-requirements/household-collaboration.md` | `User` listed as soft-deleted, `PostgreSQL` instead of `SQLite`, `INVITATION_TIMEOUT_MINUTES` 24h vs hardcoded 7d, `household-access.spec.ts` status | FIXED |
| H-6 | HIGH | `docs` | `docs/technical-design/dto-api-validation.md` | Obsolete `VALIDATION-TEST.md` / `class-validator` workflow, `ToggleItemDto` `itemId` vs `listItemId`, 20 vs 25 schemas, `main.ts:35` | FIXED |
| H-7 | HIGH | `docs` | `apps/web/README.md:19-28` | Links to obsolete Next.js `docker-compose.prod.yml` / `DEPLOY.md` contradicting `wiki/deployment/self-hosting.md` | FIXED |
| M-1 | MEDIUM | `docs` | `docs/adr/gro-adr-{003,006,010}.md`, `docs/diagrams/domain-model.puml` | Stale `Google-only` / `**Status:** Active` trailers, retired `nestjs.md` ref, missing `Item.note` (`schema.prisma:93`) | FIXED |
| M-2 | MEDIUM | `docs` | `deploy/deployment-model.md:23,113` | `deploy-staging.sh` path (`scripts/`) and `.github/workflows/docker-build.yml:34-43` lines | FIXED |
| M-3 | MEDIUM | `docs` | `specs/20261123-adopt-sddlc-workflow/code-review.md` | Track T structural check expanded to parse PlantUML quotes/aliases and symbol/fact alignment | FIXED |
| L-1 | LOW | `docs` | `.opencode/skills/{coding-standards/data-persistence,impl-review/SKILL}.md`, `wiki/{user-guide/app-features,deployment/self-hosting}.md` | `DATA-10` enum phrasing, `impl-review` Track T heading anchor, `wiki/` internal term leak + `Last Updated` dates | FIXED |
| L-2 | LOW | `docs` | `docs/technical-design/{shopping-list-state-machine,soft-delete-cascade,household-invitation-lifecycle}.md`, `docs/constraints/auth-and-deployment.md`, `docs/functional-requirements/household-collaboration.md` | Truncated sentence (`shopping-list-state-machine.md:27`), table formatting, `32^8` math, minor line shifts, `sse-notify.spec.ts` ref | FIXED |
| L-3 | LOW | `code` | `opencode.json:12-16` | Removed non-standard `"permission.task"` block while preserving `"skill"` and `"bash"` (`git push*` / `git remote *` deny) | FIXED |

**Scope values:**
- `code` — self-contained code/config change in this repo
- `docs` — documentation, comment, or `docs/`/`wiki/`/`skills/` alignment update
- `decision` — requires a human choice before execution
- `external` — external precondition outside this repo

**Disposition values:** `OPEN` | `FIXED` | `DEFERRED` | `REJECTED`

---

## Findings

### [H-1] Broken PlantUML syntax across `docs/technical-design/*.md`
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** Converted sequence/component diagrams contained escaped `\"` / doubled `""` participant quotes, Mermaid `par ... and` keywords in `offline-persistence.md`, Mermaid `-- text -->` edges, and undefined aliases (`Frontend`, `UI`, `RxDB`, `REST`, `Sync`, `Web`, `Controller`, `Service`, `Consumers`, `DB`).
- **Fix:** Normalized all quotes, replaced `and` with `else` inside `par ... end`, converted `-- text -->` to `--> : text`, and declared/aligned all package and component aliases across all 8 `docs/technical-design/*.md` files.
- **Test:** `n/a (docs)` — verified by strict Python PlantUML validator across all `docs/` diagrams.
- **Fix Note (2026-11-23):** Fixed across all 8 technical-design docs (`review:` commit).

### [H-2] Pre-`GROCERUN-61/62/63` claims and shifted lines in `rxdb-sync-protocol.md` and `offline-persistence.md`
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** Documented client-pinned `updatedAt`, `{ conflicts: SyncDocument[] }`, `take: batchSize + 1`, `25s : heartbeat` comments, `version 0` for all schemas, `Set<Subject>` for `sharedPullStreams`, shifted `database.ts` / `sync.controller.ts` / `sync.service.ts` / `useLists.ts` lines, and non-existent `localStorage.debug` / `__grocerun_resync_timer` / `sync-*.spec.ts` hooks.
- **Fix:** Aligned both docs with `item-sync.ts:103-116`, `list-item-sync.ts:128-141`, `sync.controller.ts:82,132-134`, `sync-helpers.ts:45-52,93-101`, `schema.ts:140`, `database.ts` (`862` lines), and `useLists.ts:56-99`.
- **Test:** `n/a (docs)` — verified against live source symbols and line numbers.
- **Fix Note (2026-11-23):** Updated both sync/offline technical designs (`review:` commit).

### [H-3] Tombstone retention window contradiction (`15` days vs `30` days)
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** `docs/glossary.md`, `constraints/local-first-and-sync.md`, `adr/README.md`, and `gro-adr-007` stated `15` days while `apps/server/src/sync/sync-helpers.ts:4` sets `TOMBSTONE_WINDOW_MS = 30` days.
- **Fix:** Documented the live `30`-day server constant (`sync-helpers.ts:4`) alongside the `15`-day `GROCERUN-68` target.
- **Test:** `n/a (docs)` — verified against `sync-helpers.ts:4`.
- **Fix Note (2026-11-23):** Aligned glossary, constraint, ADR index, and `gro-adr-007` (`review:` commit).

### [H-4] `auth-restoration.md` pre-`GROCERUN-39` Google-only auth and dead symbol citations
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** Cited Google-only bootstrap, non-existent `shouldRetry` / `getOidcSpaAuthState` / `__root.tsx:160-162`, `localStorage.debug`, and marked `token-cache.test.ts` as `To be written`.
- **Fix:** Aligned with `resolveOidcConfig()` (`oidc-config.ts:42-74`, `__root.tsx:33-60`), updated failure-mode rows to match `__root.tsx:76-149`, and marked `token-cache.test.ts` + `oidc-config.test.ts` as `Written`.
- **Test:** `n/a (docs)` — verified against `__root.tsx`, `oidc-config.ts`, and `token-cache.test.ts`.
- **Fix Note (2026-11-23):** Rewrote stale auth-restoration sections (`review:` commit).

### [H-5] Factual errors (`User` soft-delete, `PostgreSQL`, `INVITATION_TIMEOUT_MINUTES`, test status)
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** `soft-delete-cascade.md` listed `User` as soft-deleted (`schema.prisma:14-25` has no `deleted` on `User`), 3 technical-design docs cited `PostgreSQL` instead of `SQLite`, `household-collaboration.md` cited `INVITATION_TIMEOUT_MINUTES` (24h vs hardcoded `10080`m / 7d in `invitations.service.ts:44`), and `household-invitation-lifecycle.md:308` marked existing `household-access.spec.ts` as not yet present.
- **Fix:** Removed `User` from soft-delete lists/snippets, replaced `PostgreSQL` with `SQLite`, updated invitation expiry to 7-day window, and pointed `:308` to `invitations.spec.ts (not yet present)`.
- **Test:** `n/a (docs)` — verified against `schema.prisma`, `test/helpers.ts`, `.github/workflows/test.yml`, and `invitations.service.ts:44`.
- **Fix Note (2026-11-23):** Fixed across all 4 files (`review:` commit).

### [H-6] `dto-api-validation.md` obsolete `VALIDATION-TEST.md` workflow and count/line/field mismatches
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** Referenced nonexistent `apps/server/VALIDATION-TEST.md`, `class-validator` error strings, `ToggleItemDto.itemId` (actual `listItemId`), `20` schemas (actual `25`), missing `RemoveMemberParamsDto`, and `main.ts:40` (actual `:35`).
- **Fix:** Updated schema count (`25`), added `RemoveMemberParamsDto`, fixed `main.ts:35` & `index.ts:83-86` & `listItemId`, and pointed verification checklist to `apps/_shared/dtos/src/index.test.ts` + `apps/server/test/`.
- **Test:** `n/a (docs)` — verified against `apps/_shared/dtos/src/index.ts`, `main.ts:35`, and `household.dto.ts:6`.
- **Fix Note (2026-11-23):** Updated `dto-api-validation.md` cleanly (`review:` commit).

### [H-7] Obsolete Next.js-era self-hosting links in `apps/web/README.md`
- **Severity:** HIGH | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** `apps/web/README.md:21-27` pointed self-hosters to obsolete `apps/web/docker-compose.prod.yml` and `apps/web/DEPLOY.md` contradicting `wiki/deployment/self-hosting.md`.
- **Fix:** Replaced lines 21–27 with a direct link to `[Self-Hosting Guide](../../wiki/deployment/self-hosting.md)`.
- **Test:** `n/a (docs)` — verified by repo-wide relative Markdown link check (`0` broken links).
- **Fix Note (2026-11-23):** Updated `apps/web/README.md` (`review:` commit).

### [M-1] Stale ADR banners/trailers and missing `Item.note` in `domain-model.puml`
- **Severity:** MEDIUM | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** `gro-adr-003` and `gro-adr-006` still said Google-only and ended with `**Status:** Active`, `gro-adr-010:80` cited retired `nestjs.md`, and `domain-model.puml` omitted `Item.note : String?`.
- **Fix:** Linked `GRO-ADR-009` (`oidc-spa`, Google + generic PKCE) cleanly on both superseded ADRs, updated `gro-adr-010:80` to `STR-07` in `structure-quality.md`, and added `note : String?` to `Item` in `domain-model.puml`.
- **Test:** `n/a (docs)` — verified against `schema.prisma:48,93` and `docs/adr/`.
- **Fix Note (2026-11-23):** Updated ADRs and `domain-model.puml` (`review:` commit).

### [M-2] Minor path & line inaccuracies in `deploy/deployment-model.md`
- **Severity:** MEDIUM | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** Cited `.github/workflows/docker-build.yml:43-48` instead of `:34-43` and described `deploy-staging.sh` as repo root instead of `scripts/deploy-staging.sh`.
- **Fix:** Fixed both references in `deploy/deployment-model.md`.
- **Test:** `n/a (docs)` — verified against `.github/workflows/docker-build.yml` and `scripts/deploy-staging.sh`.
- **Fix Note (2026-11-23):** Fixed both lines in `deploy/deployment-model.md` (`review:` commit).

### [M-3] Track T structural verification gate broadened
- **Severity:** MEDIUM | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** Slice 2/3 verification only checked `@startuml`/`@enduml` tag balance and file-path existence, missing PlantUML quote/alias syntax errors and stale technical claims.
- **Fix:** Ran a strict Python validator enforcing PlantUML quote/keyword/alias hygiene and zero stale term regressions alongside `npm run lint && npm run typecheck && npm test`.
- **Test:** Verified clean in final verification gate below.
- **Fix Note (2026-11-23):** Extended verification check applied before acceptance.

### [L-1] `coding-standards` / `impl-review` wording and `wiki/` external tone/dates
- **Severity:** LOW | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** `DATA-10` implied `ListStatus`/`InvitationStatus` were `String` columns, `impl-review/SKILL.md:26` mismatched `test-design` Track T heading, and `wiki/user-guide/app-features.md` leaked internal IDs (`GROCERUN-64`, `SSE + RxDB`) with June 2026 dates.
- **Fix:** Clarified `DATA-10`, fixed the `impl-review` anchor, and cleaned `wiki/` external prose and `Last Updated: November 23, 2026` dates.
- **Test:** `n/a (docs)` — verified against `prisma/schema.prisma:122,204` and `.opencode/skills/test-design/SKILL.md:54`.
- **Fix Note (2026-11-23):** Updated skills and external `wiki/` files (`review:` commit).

### [L-2] Minor editorial gaps and off-by-a-few `file:line` / math citations in `docs/`
- **Severity:** LOW | **Scope:** `docs` | **Disposition:** FIXED
- **Problem:** `shopping-list-state-machine.md:27` truncated mid-sentence, `soft-delete-cascade.md:300-303` merged two columns, `household-invitation-lifecycle.md` miscomputed `32^8` as `6.3 × 10^28` (`~1.1 × 10^12`), `auth-and-deployment.md` cited `test.yml:10-35` (`1-34`), `household-collaboration.md:40` cited `sse-notify.spec.ts`, and minor line shifts appeared across `useLists.ts`/`useInvitations.ts`/`lists.service.ts`/`helpers.ts`.
- **Fix:** Completed the truncated sentence, fixed table columns, corrected `32^8` math and `file:line` numbers, and removed the `sse-notify.spec.ts` reference.
- **Test:** `n/a (docs)` — verified against live source files.
- **Fix Note (2026-11-23):** Fixed all editorial/citation details (`review:` commit).

### [L-3] `opencode.json` `"permission.task"` key clarity
- **Severity:** LOW | **Scope:** `code` | **Disposition:** FIXED
- **Problem:** `opencode.json` included `"permission.task"` alongside `"skill"` and `"bash"`.
- **Fix:** Removed `"task"` block while preserving `"skill"` and `"bash"` (`git push*` / `git remote *` deny) (`standard-only`, authorized by `"fix all!"`).
- **Test:** `standard-only` — verified JSON validity and retained push/remote deny rules.
- **Fix Note (2026-11-23):** Cleaned `opencode.json` (`review:` commit).

---

## Standalone Test Gaps

- None.

## Checked and Cleared & Positive Notes

- **OpenCode V2 & Stack Purity (`.opencode/`, `AGENTS.md`):** Zero leftover `.claude/`, `CLAUDE.md`, `AskUserQuestion`, `WebFetch`, `subagent_type`, Jira/Confluence, Java/Spring/MockMvc/Liquibase/Testcontainers, `BTO-`, or `grocerun-*` references remain.
- **Git Push / Remote Deny (`opencode.json:8-11`):** `"git push*": "deny"` and `"git remote *": "deny"` are preserved.
- **Docs vs. Wiki Boundary (`docs/README.md`, `wiki/README.md`, `docs-promote/SKILL.md`):** Internal engineering truth (`docs/`) and external end-user/self-hosting guides (`wiki/`) remain cleanly separated, with `wiki/` included in Step 5 `docs-promote`.
