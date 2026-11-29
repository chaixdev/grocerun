# Spec Seed: Household-Scoped Items, Multi-Store Layouts & Preferred Store

- **Status:** Draft Seed *(ungrilled — run Step 1 `refine-spec` + `grilling` before planning)*
- **Related Backlog ID:** `GROCERUN-13` (supersedes/evolves per-household shared item catalog)
- **Created:** 2026-11-30

---

## Context & Trigger

Currently, `Item` is scoped to a single `Store`, and `List` is tied to a single `Store`. In real-life shopping (e.g. choosing on the fly between Okay and Colruyt depending on which store you pass), this forces predicting the store a week in advance, duplicates items across stores, splits `purchaseCount`, and makes partial multi-store trips awkward.

## Core Idea (Initial Seed)

1. **Household-scoped `Item`:** Items belong to a `Household` rather than a `Store`, carrying household-wide `name`, `note`, and `purchaseCount`.
2. **Store availability & per-store layout:** Adding an item to a store creates an "available at" placement for that store, preserving each store's own aisle/section layout and ordering.
3. **Flexible store-switched shopping:** Shop for all needed household items at whichever store you visit, dynamically re-ordering the same list of items according to that store's layout without deciding in advance.
4. **Preferred store:** Optional ability to mark a preferred store for an item (e.g. "usually bought at Colruyt, also available at Okay").

## Initial Open Questions for Step 1 Grilling

- How should items on the active list that have no layout placement yet at the chosen store appear (e.g. "Uncategorized / New at this store" group, auto-creating placement when assigned or checked)?
- While shopping at a store, should there be a filter/toggle between *"All needed items"* vs *"Available at this store"* / *"Preferred here"*?
- Should a household have one living active list (with "Complete Trip" archiving checked items into a Trip record and leaving unchecked items), or retain multiple named lists?
- How should existing store-scoped `Item` rows migrate when two stores already have items with the same name (e.g. merge by normalized name within household, summing `purchaseCount`)?
