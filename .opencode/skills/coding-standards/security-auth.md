# Security, Auth & Observability (Track F)

## OIDC & Client Session Hygiene

- **SEC-01** Keep one `oidc-spa` client instance (`@/core/auth/oidc.ts`). Feature/route code must import auth state only via `@/core/auth` (`useAuth()`, `requireAuth()`, `session.ts`) — never call `useOidc()` or `getOidc()` directly outside `core/auth/`.
- **SEC-02** Preserve provider neutrality: PKCE without client secret for standard OIDC providers (Authentik, Keycloak); `__unsafe_clientSecret` and `__unsafe_useIdTokenAsAccessToken` apply **only** when `issuerUri` is `accounts.google.com`.
- **SEC-03** Primary Bearer tokens live in memory only. `token-cache.ts` (`localStorage`) is strictly a mobile restoration fallback bounded by JWT `exp` (`60s` expiry skew) and a `30s` logout re-seed block (`clearInvalidAppAuth` on `401`). The durable identity (`grocerun:auth-identity`) is stored separately and may **only** be cleared on explicit logout or `invalidateSession()`; `clearCachedAuth()` must never delete it, so an offline cold boot can still identify the account after token expiry. Never weaken those bounds.
- **SEC-04** Route guards (`requireAuth()` in `@/core/auth/guard.ts`) protect all authenticated TanStack routes; `/login` is the explicit public route.

## Server Auth, Authorization & Logging

- **SEC-05** Apply `@UseGuards(AuthGuard)` at controller class level by default and use `@CurrentUser()` for identity; never trust user/household IDs from request bodies over verified membership.
- **SEC-06** Allow `?token=` query-param auth **only** on the SSE `EventSource` stream endpoint `GET /api/v1/sync/stream` (via `getStreamUrl()`); every REST endpoint (`/api/v1/*` controllers) requires `Authorization: Bearer`. Collection pull/push endpoints no longer exist.
- **SEC-07** Never log Bearer tokens, OIDC secrets, invite tokens, emails, or full request bodies.
- **SEC-08** Server logging must use NestJS `Logger` with structured context (no `console.log` — `no-console: error` on server); log `4xx` client mistakes at `warn` or below, and `5xx`/unexpected faults at `error` with stack context.
- **SEC-09** Validate all server environment config through `apps/server/src/config.ts` (`GROCERUN-51` / `GRO-ADR-010`) — fail fast at startup on invalid/missing required variables (`OIDC_AUDIENCE` in production, etc.).
