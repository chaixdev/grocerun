# Data & Persistence (Track C)

## Prisma & Soft-Delete Discipline

- **DATA-01** All 6 domain models (`Household`, `Store`, `Section`, `Item`, `List`, `ListItem`) use `deleted: Boolean` + `deletedAt: DateTime?`. Every `findFirst`, `findMany`, `count`, or `updateMany` on domain models must filter `deleted: false` unless explicitly querying tombstones for sync or restore-on-create. (`Invitation` uses `InvitationStatus` instead of soft-delete.)
- **DATA-02** Prefer `findFirst` with `deleted: false` over `findUnique` for domain lookups; reserve `findUnique` for unique tokens/accounts (`Account`, `User`, `Invitation.token`).
- **DATA-03** Always specify explicit `select` or `include` (filtering nested relations with `where: { deleted: false }`); never return unfiltered `select *` rows containing internal sync fields when not needed.
- **DATA-04** Access-scope every query before reading or mutating (`verifyHouseholdAccess` / `verifyStoreAccess`), never after.
- **DATA-05** Never use raw `$queryRaw` / `$executeRaw` outside proven SQLite-specific search cases; any raw SQL must explicitly include `deleted = 0` and use parameterized inputs.

## Transactions, Cascades & Migrations

- **DATA-06** Wrap multi-step or TOCTOU-prone read-then-write mutations (e.g., `addItem`, `completeList`, restore-on-create, cascades) in interactive `prisma.$transaction(async (tx) => { ... })`. Pass `tx` (`Prisma.TransactionClient`) into shared cascade helpers — never bare `PrismaService`.
- **DATA-07** Soft-delete cascades (`apps/server/src/shared/cascade-soft-delete.ts`) must delete children before parents: `ListItem → List → Item → Section → Store → Household`.
- **DATA-08** Restore-on-create: when creating a record matching a soft-deleted natural key (`Item[storeId, name]`, `ListItem[listId, itemId]`), restore (`deleted: false, deletedAt: null`) in a transaction so sync IDs remain continuous.
- **DATA-09** Schema changes require a new kebab-case Prisma migration (`npx prisma migrate dev --name <desc>` in `apps/server`); never edit committed migrations.
- **DATA-10** Prefer `String` columns with Zod validation for new domain status/category fields (`ListStatus` and `InvitationStatus` already exist as native Prisma `enum`s in `apps/server/prisma/schema.prisma:122,204` — avoid adding new native Prisma enums on SQLite).

## Client-Side Persistence

- **DATA-11** Generate offline command IDs and client `itemId`/`listItemId` values client-side (`crypto.randomUUID()` / `newLocalId()`) before enqueueing; never wait for server-issued IDs. Send them on `ADD_ITEM` and remap to canonical server IDs from the response.
- **DATA-12** Keep client persistence account-scoped: the query cache store is `grocerun-tq-cache-{accountKey}` and the outbox store is `grocerun-outbox-{accountKey}-v1`. Any new persisted client cache/queue must key on the OIDC `sub` and be cleared on logout, account switch, or revocation. Never reintroduce RxDB/Dexie collections or a client database replica.
