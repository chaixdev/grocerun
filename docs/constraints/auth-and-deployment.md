# Constraints: Auth and Deployment

Binding constraints for authentication, runtime packaging, and verification boundaries (see [system overview diagram](../diagrams/system-overview.puml)).

## Fixed Boundaries

- **Pure-SPA OIDC without a BFF session layer (`GRO-ADR-009`).** Authentication runs client-side via `oidc-spa` (`apps/web/src/core/auth/oidc.ts`), sending Bearer ID/access tokens directly to NestJS (`apps/server/src/auth/auth.guard.ts`) validated against provider JWKS (`apps/server/src/auth/oidc-server.ts`).
- **Google OIDC browser-secret exception.** Standard OIDC providers (Authentik, Keycloak) use secretless PKCE; `__unsafe_clientSecret` and `__unsafe_useIdTokenAsAccessToken` are injected strictly when `issuerUri` targets `accounts.google.com` (`apps/web/src/core/auth/oidc-config.ts`).
- **Bounded mobile restoration cache (`GRO-ADR-009`).** `apps/web/src/core/auth/token-cache.ts` caches tokens in `localStorage` solely for Android full-page restoration fallback, bounded by JWT `exp` (`60s` freshness skew) and a `30s` logout re-seed block.
- **SSE `?token=` query-param exception.** Browser `EventSource` cannot send `Authorization` headers; `AuthGuard` accepts `?token=` exclusively for `/sync/stream` and `/sync/:collection/stream` endpoints (`apps/server/src/auth/auth.guard.ts`).
- **Single-container runtime (`Dockerfile`).** Production builds serve both NestJS API (`/api/v1/*`, `/health`) and static Vite SPA assets from one Node container backed by a single persistent SQLite file (`/app/data/prod.db`).
- **Fail-fast validated config (`GRO-ADR-010`).** Server startup validates all environment variables up front via `apps/server/src/config.ts` and refuses to boot on missing/invalid config (`OIDC_AUDIENCE` required in production).
- **Automated CI vs. local-only E2E boundary.** GitHub Actions (`.github/workflows/test.yml:1-40`) runs `prisma generate`, `npm run lint`, `npm run typecheck`, `npm test` (`@grocerun/dto`, `grocerun-server`, `grocerun-web`), and `npm run build`. Playwright E2E (`apps/e2e/package.json:3`) is local-only and requires `npm run dev` first.
- **Strict TypeScript and monorepo isolation.** All packages enforce `strict: true`; runnable apps never import directly from each other and share contracts solely via `@grocerun/dto` (`apps/_shared/dtos/src/index.ts`).
