# Error Handling (Track A)

## TypeScript & Null Discipline

- **ERR-01** Enable `strict: true` in every `tsconfig.json`; never weaken null checks.
- **ERR-02** Use `??` instead of `||` for defaults (`||` coalesces `0`, `""`, and `false`).
- **ERR-03** Prefer discriminated unions (e.g., `{ allowed: true } | { allowed: false; reason: ... }`) over bare booleans when callers need failure reasons.
- **ERR-04** Use `unknown` + narrowing/Zod parsing; `any` is banned except behind a narrow typed facade for a third-party boundary that forces it.

## Server (NestJS)

- **ERR-05** Throw NestJS `HttpException` subclasses (`NotFoundException`, `ForbiddenException`, `BadRequestException`, `ConflictException`) — never return `{ error: ... }` with HTTP 200.
- **ERR-06** Cross-household access failures MUST throw `ForbiddenException` (`403`), never `NotFoundException` (`404`), to avoid leaking resource existence.
- **ERR-07** Keep exception messages user-safe; attach machine-readable `code` fields for structured UI handling (e.g., `NEEDS_SECTION`).
- **ERR-08** Name throwing access/invariant helpers `assert*` or `verify*` (e.g., `verifyStoreAccess`, `verifyHouseholdAccess`).
- **ERR-09** Fire-and-forget operations (such as SSE broadcasts) must attach `.catch((err) => this.logger.warn(...))` — never swallow errors silently with `.catch(() => {})`.

## Client Mutations & Outbox

- **ERR-10** The `OutboxEngine` (`apps/web/src/core/outbox/outbox-engine.ts`) must keep transient failures queued (network, `5xx`, `401`, `408`, `429`) with capped backoff, and drop only permanent `4xx` rejections — for example `400 LIST_COMPLETED` or `403 HOUSEHOLD_ACCESS_REVOKED` — raising a rejection toast and invalidating affected queries. Never retry a permanent rejection; that produces an infinite retry loop.
- **ERR-11** Every async React component/route must render loading, error, and empty/success states — never spin indefinitely or fail silently.
- **ERR-12** Mutation hooks (`useMutation`, including `useMutation` wrapping `useEnqueueCommand`) must accept `onSuccess`/`onError` callbacks and callers must surface failures (toast or inline error UI). Online-only mutations (list lifecycle, household/store/section admin) must be wrapped in `requireOnline()` so they fail fast instead of being queued.
- **ERR-13** Outbound server HTTP/network calls must set explicit timeouts (`AbortSignal.timeout(...)`); never leave unbounded awaits on external services.
