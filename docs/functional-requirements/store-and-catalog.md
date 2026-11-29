# Store and Catalog Functional Requirements

Observable behaviours for grocery stores, physical aisle ordering, and store-scoped item catalogs.

## GRO-FR-005: Store Management

Household members manage physical stores inside each household.

**Acceptance criteria**

1. Given a household member creates a store with a name (and optional location), when saved, then the store appears for all members of that household.
2. Given a member edits a store's name or location, when saved, then the updated metadata propagates to household members.
3. Given a member deletes a store, when confirmed, then the store and its sections, catalog items, and lists are deleted.

**Source:** `apps/server/src/stores/stores.service.ts`, `apps/server/src/shared/cascade-soft-delete.ts`, `apps/web/src/routes/stores.tsx`

## GRO-FR-006: Ordered Aisle Sections

Each store defines ordered aisle sections matching the shopper's walk-through path.

**Acceptance criteria**

1. Given a household member adds, renames, or reorders sections within a store, when persisted, then sections maintain their explicit `order` sequence and list items group under them accordingly.
2. Given a section is deleted, when completed, then items previously assigned to that section retain their catalog membership with their section cleared (`null`) rather than being deleted.

**Source:** `apps/server/src/sections/sections.service.ts`, `apps/web/src/routes/stores_.$storeId.tsx`, `apps/server/test/smoke/soft-delete.spec.ts`, `apps/server/test/auth/household-access.spec.ts`

## GRO-FR-007: Store-Scoped Item Catalog

Each store maintains an independent catalog of items with section assignment, default unit, and purchase history.

**Acceptance criteria**

1. Given an item name does not yet exist in a store's active catalog, when a user adds it for the first time, then the item is created scoped to that store with an optional aisle section and default unit.
2. Given an item with the same name exists in two different stores, when updated in one store, then the other store's item section, unit, and purchase history remain independent.
3. Given an item was previously soft-deleted in a store, when added again by name, then the existing catalog identity is restored rather than creating a duplicate.

**Source:** `apps/server/src/items/items.service.ts`, `apps/server/src/lists/lists.service.ts`, `apps/server/test/items/store-catalog.spec.ts`, `apps/server/test/lists/client-ids.spec.ts`
