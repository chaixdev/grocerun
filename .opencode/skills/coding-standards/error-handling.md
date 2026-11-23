# Error Handling (Track A)

## TypeScript & Null Discipline

- **ERR-01** Enable `strict: true` in every `tsconfig.json`; never weaken null checks.
- **ERR-02** Use `??` instead of `||` for defaults (`||` coalesces `0`, `""`, and `false`).
- **ERR-03** Prefer discriminated unions (e.g., `{ allowed: true } | { allowed: false; reason: ... }`) over bare booleans when callers need failure reasons.
- **ERR-04** Use `unknown` + narrowing/Zod parsing; `any` is banned except behind a narrow typed facade where RxDB forces it.

## Server (NestJS)

- **ERR-05** Throw NestJS `HttpException` subclasses (`NotFoundException`, `ForbiddenException`, `BadRequestException`, `ConflictException`) — never return `{ error: ... }` with HTTP 200.
- **ERR-06** Cross-household access failures MUST throw `ForbiddenException` (`403`), never `NotFoundException` (`404`), to avoid leaking resource existence.
- **ERR-07** Keep exception messages user-safe; attach machine-readable `code` fields for structured UI handling (e.g., `NEEDS_SECTION`).
- **ERR-08** Name throwing access/invariant helpers `assert*` or `verify*` (e.g., `verifyStoreAccess`, `verifyHouseholdAccess`).
- **ERR-09** Fire-and-forget operations (such as SSE broadcasts) must attach `.catch((err) => this.logger.warn(...))` — never swallow errors silently with `.catch(() => {})`.

## RxDB Sync & Client

- **ERR-10** Sync push handlers (`pushItems`, `pushListItems`) must return typed conflict/tombstone documents (`withConflictReason(..., reason)`) rather than throwing HTTP exceptions for domain rejections (`LIST_COMPLETED`, `MEMBERSHIP_REVOKED`, `DELETED`, `CONCURRENT_EDIT`, `DUPLICATE`). Throwing triggers infinite RxDB retry loops.
- **ERR-11** Every async React component/route must render loading, error, and empty/success states — never spin indefinitely or fail silently.
- **ERR-12** Mutation hooks (`useRxMutation`, `useMutation`) must accept `onSuccess`/`onError` callbacks and callers must surface failures (toast or inline error UI).
- **ERR-13** Outbound server HTTP/network calls must set explicit timeouts (`AbortSignal.timeout(...)`); never leave unbounded awaits on external services.
