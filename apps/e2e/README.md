# E2E Testing (Playwright Critical Journeys)

Per [GRO-ADR-008](../../docs/adr/gro-adr-008-testing-strategy-revision.md), Playwright tests are limited to
**3–6 critical journey specs** that only a real browser can validate. All other coverage lives at
lower layers (server integration, web component, unit).

## Current State (2026-11-29)

21 Playwright tests across 6 spec files, run against the **production build** served by
`vite preview` so the offline/PWA journeys exercise the real service-worker app shell.

The harness uses a test-auth bypass: a test JWT is injected into
`sessionStorage.__grocerun_test_token__` before page load; the web app bootstraps oidc-spa in mock
mode (`isUserInitiallyLoggedIn: true`) and the API client uses the injected token for all Bearer
requests. The mock identity's `sub` claim drives the per-account query cache and command outbox
exactly like a live session, so account isolation is exercised for real.

DB fixtures are seeded via REST API and reset between tests.

## Active Journeys

| Spec | Tests | Coverage |
|------|-------|----------|
| `smoke.spec.ts` | 3 | Login heading, generic `Sign in` button, root loads without crash |
| `list-journey.spec.ts` | 5 | Store navigation, list creation, add item (section dialog), duplicate handling, Go Shopping enable |
| `shopping-journey.spec.ts` | 7 | Start shopping, check items, checked count, Finish/Complete, Trip Summary missing items, Resume/Cancel, two-member convergence |
| `offline-outbox.spec.ts` | 3 | Offline queue + pending pill, offline cold reload, reconnect drain, offline add replay, `LIST_COMPLETED` rejection toast + reconciliation |
| `revocation.spec.ts` | 2 | Removed member loses cached household + queued edit, account switch never renders/replays the previous account's outbox |
| `account-switch.spec.ts` | 1 | Account A's private store never renders for account B in one profile |

## How It Works

```
Playwright test
  → seedPlaywrightFixtures()   (single SQLite reset + user upsert, then REST household/store/section)
  → page.addInitScript()       (inject token into sessionStorage)
  → page.goto('/lists')        (web app detects token, bootstrapOidc mock, route guard passes)
  → test assertions            (data-testid selectors, role-based selectors)
```

Fixture/setup HTTP goes through `helpers/api.ts#apiFetch` (`Connection: close`) so a request can
never reuse a keep-alive socket the NestJS dev server already timed out (`read ECONNRESET`).

## Key Constraints

- **Each test gets a fresh DB** (`beforeEach` calls `seedPlaywrightFixtures` → resets all tables)
- **Unique list names per test** (timestamp suffix)
- **No `page.route` interception** — the API client uses the injected `sessionStorage` token
- Chromium only, single worker (DB lock safety)
- Offline specs register the built `sw.js` explicitly: `registerAppServiceWorker()` defers in test
  mode (unit-tested in behaviour 5.1), but the journeys must validate the emitted shell artifact

## Running

```bash
# One-command local run: builds the web app, starts server (test mode) + preview, runs tests
npm run e2e:run -w e2e

# Equivalent direct script invocation
./scripts/run-e2e.sh

# Pass Playwright args after --
npm run e2e:run -w e2e -- --grep "Offline"
```

## Missing

- **Invitation journey** — accepts a household invitation end-to-end (stretch goal).
