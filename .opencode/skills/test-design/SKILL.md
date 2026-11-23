---
name: test-design
description: Test-first protocol and test-surface rules for Grocerun: per-slice behaviour list, Vitest/Supertest/RTL/Playwright seams and levels, red-first loop with evidence, break-it check, and Track T test-surface audit. Load in Step 2 (plan's Test Design), Step 3 (implement), and Step 4 (impl-review Track T).
---

# Test Design

One source for how tests are chosen, written, and judged in Grocerun. `refine-plan` uses it to write `plan.md`'s Test Design, `implement` uses it to run the red-green-break-it loop, and `impl-review` uses it for Track T. A test earns its place by catching a failure someone would notice; it is not proof that code exists.

## Seams and Levels

A **seam** is the public boundary a behaviour is observed through. Tests sit at seams, never against private internals.

| Level | Tool & Environment | Use for | Not for | Runs in |
|---|---|---|---|---|
| **Unit** | Vitest (Node) | Pure functions, `@grocerun/dto` Zod schemas, pure sync/domain helpers | Anything needing Prisma SQLite, Express/Nest HTTP, or DOM | CI `test` job (`npm test`) |
| **Server integration** | Vitest + Supertest (`createTestApp`, real SQLite + `makeTestToken()`) | NestJS controllers, `ZodValidationPipe`, Prisma `$transaction`/cascades, sync pull/push handlers, 403 household isolation | Mocking Prisma or `AuthGuard` | CI `test` job (`npm test`) |
| **Web component / hook** | Vitest + React Testing Library + `userEvent` (jsdom, RxDB) | UI states (loading/error/empty/data), optimistic RxDB mutations, RHF+Zod validation | Snapshot tests, testing RxDB internals | CI `test` job (`npm test`) |
| **Playwright E2E** | Playwright (Chromium, `data-testid` selectors, API-seeded fixtures) | Critical composed cross-page, auth-restoration, or offline-sync journeys | Duplicating controller/component checks; `waitForTimeout`; conditional guards | **Local-only** (`npm run e2e:run -w e2e` with `npm run dev`) |
| **Static / structural** | `eslint`, `tsc --noEmit`, or deterministic CLI validators | Docs/workflow/link/diagram/config-only tasks | Replacing behavioural tests for runtime code | CI `test` job (`npm run lint`) + local |

- Verify the `Runs in` column against `.github/workflows/test.yml` (`lint` + `npm test` run in CI; `typecheck`, `build`, and `e2e:run` must be noted accurately — **never cite local-only Playwright tests as automated CI coverage**).
- Never mock Prisma (`apps/server/test/` uses real SQLite via `createTestApp()` and `clearDomainData()` in `beforeEach`) and never mock `AuthGuard` (use `makeTestToken()`).
- In Playwright (`apps/e2e/tests/`), use `data-testid` selectors only, API-seeded fixtures, and `expect().toBeVisible()` / `waitForURL()` — never `waitForTimeout` or conditional `if (isVisible())` guards.

## The Behaviour List

Before writing code for a slice, confirm one row per behaviour in `plan.md`:

| ID | Behaviour (AC/EC) | Seam | Level | Fails when / who notices | Runs in | Test (filled in at Step 3) |
| --- | --- | --- | --- | --- | --- | --- |

Rules:
1. **One seam per behaviour.** Test at the cheapest valid level unless the row explains why two levels are needed.
2. **Every row names a failure someone would notice.** No user/caller-observable failure means no test (and no production code).
3. **No test for code no caller reaches in this slice.** Future-milestone stubs get a signature only, not logic or tests.
4. **Expected values come from outside the code.** Literals, worked examples, `spec.md` — never recompute expectations the same way production code does.
5. **Hard cases get a deterministic harness.** Use `vi.useFakeTimers()` (no real `setTimeout` waits), explicit timestamps/checkpoints, real SQLite transactions, or injected clock/storage boundaries.
6. **Slice size.** Keep slices small enough for one coherent, reviewable commit.

## The Loop (Step 3)

Per behaviour row, vertically, one at a time:
1. **Red.** Write one test (plus minimal stubs so it compiles). Run it and capture the verbatim assertion failure.
2. **Green.** Write the minimum code to pass. Run it and capture the pass.
3. Repeat for the next row. Refactor only on green.

**Exempt from red-first** (written with the code, each named): Prisma migrations, config/env wiring, lifted files, pure renames, and doc-only/workflow changes. For exempt code, the **break-it check** (or deterministic structural check for doc/config slices) stands in.

**Break-it check.** For each behaviour with logic, temporarily delete or invert the key production line, run the focused test, confirm it fails, restore the line, and paste the failure. If the test still passes, fix or delete the test.

**Evidence.** Paste red, green, and break-it outputs in the session and summarize in the slice report (commits stay clean without pasted logs). Fill mapped test names into `plan.md`'s behaviour list.

## Test-Surface Review (Step 4 — Track T)

Audit diff tests for:
- Tests of mechanism instead of behaviour (mocking Prisma/AuthGuard, asserting internal helper calls).
- Tautological assertions or tests still passing with the key production line removed.
- Same behaviour duplicated across Vitest + Playwright without stated justification.
- Speculative/unreachable code tests or `plan.md` behaviour rows missing a mapped test.
- Playwright violations (`waitForTimeout`, non-`data-testid` selectors, conditional guards) or local-only tests cited as CI acceptance evidence.

Deleting a bad test (and any unreachable production code it tests) is a valid finding fix.
