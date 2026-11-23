# REST API & Shared DTOs (Track D)

## Shared Zod Contracts (`apps/_shared/dtos/`)

- **API-01** Define every API request/input Zod schema once in `apps/_shared/dtos/src/index.ts` (`@grocerun/dto`) and share across `apps/server` and `apps/web`. Never duplicate schemas per app.
- **API-02** Derive frontend React Hook Form schemas from `@grocerun/dto` schemas (`.omit()`, `.extend()`, `.pick()`) rather than writing parallel validation objects.

## NestJS Controllers & Responses

- **API-03** Use `createZodDto(Schema)` in controllers and rely on the global `ZodValidationPipe` (`apps/server/src/main.ts:35`). Never hand-validate body/params or manually parse strings in controllers.
- **API-04** Keep controllers thin: extract `@CurrentUser()`, `@Param()`, `@Body()`, delegate to a single service method, and return the typed entity or `void`. Never inject `PrismaService` into controllers.
- **API-05** Use HTTP status codes (`200`/`201`/`204` vs `4xx`) for success/failure; new endpoints must return the entity or `void`, not `{ success: true }` wrapper objects (legacy wrappers exist in older handlers — don't copy them).
- **API-06** Bound collection endpoints with pagination or explicit limits (`take` / checkpoint batching); never return unbounded lists.
- **API-07** All HTTP routes remain under `/api/v1` global prefix except `/health` (`apps/server/src/main.ts:24-26`).
