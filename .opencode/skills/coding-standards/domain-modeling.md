# Domain Modeling (Track H)

## Core Aggregates & Ownership

- **DOM-01** `Household` is the sole collaboration and authorization root. Every `Store`, `Section`, `Item`, `List`, `ListItem`, and `Invitation` belongs directly or transitively to a `Household`.
- **DOM-02** `Store` catalogs are store-scoped: the same item name in two stores is two distinct `Item` records (`@@unique([storeId, name, deleted])`), each with its own `sectionId`, `purchaseCount`, and `lastPurchased`.
- **DOM-03** Only the household owner (`ownerId`) may rename or delete a `Household` (and deletion requires no other active members); any member may leave (`HouseholdMember`).

## Shopping List Lifecycle & Collaborative Semantics

- **DOM-04** `List.status` has three valid states: `PLANNING`, `SHOPPING`, and `COMPLETED`.
- **DOM-05** At most **one active (`PLANNING` or `SHOPPING`) list** may exist per `Store` at a time (`createList` returns the existing active list if present).
- **DOM-06** Collaborative shopping (`GROCERUN-64`): there is **no** exclusive shopper lock (`assignedTo` does not exist). Any household member can edit items or transition `PLANNING → SHOPPING` (idempotent if already `SHOPPING`), `SHOPPING → PLANNING` (`cancelShopping`), or `PLANNING|SHOPPING → COMPLETED` (`completeList`).
- **DOM-07** `COMPLETED` is a terminal immutable state: once completed, no list or `ListItem` mutation is permitted — the server returns `400` with `code: 'LIST_COMPLETED'` and the client's `OutboxEngine` drops the queued command with a rejection toast. `completeList` atomically updates `Item.purchaseCount` and `lastPurchased` for checked items inside a single `$transaction` and is idempotent.

## Invitations

- **DOM-08** `Invitation` uses explicit status transitions (`ACTIVE → COMPLETED | EXPIRED | REVOKED`) rather than soft-delete flags, with lazy expiry enforcement against `expiresAt`.

## What Not to Over-Model

- **DOM-09** Keep domain state simple (`ListStatus`, `InvitationStatus` string enums validated via Zod); do not reintroduce shopper locks, multi-tenant org hierarchies, or unrequested catalog taxonomies.
