# Structure & Quality (Track G)

## Monorepo & Module Boundaries

- **STR-01** Runnable apps (`apps/web`, `apps/server`, `apps/e2e`) must never import from each other (`../../server/...`). Cross-app schemas and types live strictly in `apps/_shared/dtos/` imported via `@grocerun/dto`.
- **STR-02** Cross-cutting server helpers (`AccessService`, `CascadeSoftDelete`, `SseSyncBroadcastService`, `sync-change.ts`) live in `apps/server/src/shared/` (`SharedModule`), never duplicated or imported laterally across feature modules.
- **STR-03** Cross-feature frontend utilities (`auth`, `query`, `outbox`, `sse`, `pwa`, `lib`, `config`, `diagnostics`) live in `apps/web/src/core/`, not buried inside `features/`.
- **STR-04** Never bypass path aliases (`@/*` in `web`, `@grocerun/dto` across apps) with deep relative imports into another package's `src/`.

## TypeScript, Lint & Static Gates

- **STR-05** Zero `any` (`@typescript-eslint/no-explicit-any: error`), zero unused vars (`@typescript-eslint/no-unused-vars: error`), zero `console.log` on server, and `tsc --noEmit` clean across all workspaces.
- **STR-06** ESLint must pass with zero errors/warnings (`npm run lint`); `npm run typecheck` and `npm test` must pass before accepting any change.
- **STR-07** Constructor injection only in NestJS (`@Inject()` property injection is banned).
- **STR-08** Keep functions/components cohesive; extract pure domain/sync helpers when branching grows, without inventing speculative one-off abstractions or interfaces.
- **STR-09** Dead or commented-out code is deleted, not kept "just in case" (git history retains it).

## Scope, Dependencies & Comments

- **STR-10** No scope creep: changes must match `spec.md` and `plan.md`; forward-milestone stubs carry signatures only (no unreached logic or speculative config flags).
- **STR-11** Dependencies must be earned: audit bundle and security impact before adding npm packages; prefer standard Web/Node/existing libraries over new runtime dependencies.
- **STR-12** Comments explain *why* an invariant or non-obvious trade-off exists — never narrate what the code does and never leave task-ID/historical status chatter inside production comments.
