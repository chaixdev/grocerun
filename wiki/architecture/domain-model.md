# Domain Model

This view describes Grocerun's durable grocery-domain entities and their core
relationships. The source of truth for fields and constraints is
`apps/server/prisma/schema.prisma`.

## Core Entities and Relationships

```mermaid
erDiagram
    User ||--o{ Account : "has external identities"
    User ||--o{ Session : "legacy session records"
    User ||--o{ Household : "owns"
    User }o--o{ Household : "member of"
    User ||--o{ Invitation : "creates"

    Household ||--o{ Store : "owns"
    Household ||--o{ Invitation : "has invitations"

    Store ||--o{ Section : "has layout"
    Store ||--o{ Item : "has catalog items"
    Store ||--o{ List : "has shopping lists"

    Section ||--o{ Item : "groups items"
    List ||--o{ ListItem : "contains"
    Item ||--o{ ListItem : "appears on lists"

    User {
        string id PK
        string name
        string email UK
        datetime emailVerified
        string image
    }

    Account {
        string id PK
        string userId FK
        string type
        string provider
        string providerAccountId
        string id_token
    }

    Household {
        string id PK
        string name
        string ownerId FK
        boolean deleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    Store {
        string id PK
        string name
        string location
        string imageUrl
        string householdId FK
        boolean deleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    Section {
        string id PK
        string name
        int order
        string storeId FK
        boolean deleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    Item {
        string id PK
        string name
        string storeId FK
        string sectionId FK
        int purchaseCount
        datetime lastPurchased
        string defaultUnit
        boolean deleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    List {
        string id PK
        string name
        string storeId FK
        string status
        boolean deleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    ListItem {
        string id PK
        string listId FK
        string itemId FK
        boolean isChecked
        float quantity
        string unit
        float purchasedQuantity
        boolean deleted
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    Invitation {
        string id PK
        string token UK
        string householdId FK
        string creatorId FK
        string status
        datetime expiresAt
        datetime createdAt
        datetime updatedAt
    }
```

## Entity Groups

### Identity

- `User` is Grocerun's local user record.
- `Account` links an external identity provider account to a local user. Current
  production auth is Google OIDC through `oidc-spa`.
- `Session` and `VerificationToken` remain in the schema from earlier auth eras,
  but the active app auth path validates Google ID tokens via NestJS `AuthGuard`.

### Collaboration

- `Household` is the primary collaboration boundary.
- A household has one owner (`ownerId`) and many member users.
- Stores, invitations, and shopping data are scoped through households.

### Store Layout and Catalog

- `Store` belongs to a household.
- `Section` models a store's physical layout and ordering.
- `Item` is the store-scoped catalog item. It replaced older `CatalogItem`
  language in previous docs.
- Items may belong to a section and accumulate usage signals such as
  `purchaseCount` and `lastPurchased`.

### Shopping

- `List` represents a shopping list for a store.
- `List.status` follows the `PLANNING -> SHOPPING -> COMPLETED` lifecycle.
- Shopping is collaborative: any household member can edit `PLANNING` or
  `SHOPPING` lists; `COMPLETED` lists are immutable.
- `ListItem` joins a list to an item and records checked/purchased state.

### Invitations

- `Invitation` uses an explicit status lifecycle:
  `ACTIVE`, `COMPLETED`, `EXPIRED`, `REVOKED`.
- Invitations are not soft-deleted because terminal statuses already model their
  lifecycle.

## Cross-Cutting Model Rules

### Household as collaboration boundary

All domain access must be scoped by household membership. Server services must
verify access before returning or mutating household-owned data.

### Store-specific catalogs

Items are scoped to stores because grocery layouts and product habits differ per
store. The same item name in two stores is represented as two `Item` records.

### Soft-delete as default domain lifecycle

The main domain models (`Household`, `Store`, `Section`, `Item`, `List`,
`ListItem`) use `deleted` and `deletedAt`. Queries must filter active records
unless explicitly dealing with tombstones/sync.

### Sync checkpoint compatibility

Replicated models include `(updatedAt, id)` indexes. Sync pull uses that pair for
deterministic pagination.

## Example Journeys

### New User

```text
1. User signs in with Google.
2. Auth service resolves or creates local User and Account records.
3. System creates or exposes the user's household membership.
4. User creates a Store.
5. User creates Sections and Items for that store.
6. User creates a List and adds ListItems.
```

### Active Shopping

```text
1. Any household member starts a List.
2. List status changes from PLANNING to SHOPPING (idempotent if already SHOPPING).
3. Any household member can check off or update ListItems collaboratively during the trip.
4. Changes converge across household members via RxDB sync and SSE resyncs.
5. Any household member completes or cancels the trip; COMPLETED lists become immutable.
```

## Related Architecture Views

- [System Overview](./system-overview.md)
- [Data Sync and Concurrency](./data-sync-and-concurrency.md)
- [Security and Auth](./security-and-auth.md)

---

**Last Updated:** June 15, 2026
