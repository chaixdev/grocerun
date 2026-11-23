# User Stories

This directory contains consolidated user stories for Grocerun, migrated from the legacy wiki and updated with current implementation status and test coverage.

## Story Index

### ✅ Implemented
- [US-3: Household Collaboration](./US-03-household-collaboration.md) - Multi-user households with invitation system and live SSE sync
- [US-6: Responsive Shell](./US-06-responsive-shell.md) - Mobile/desktop responsive navigation
- [US-8: Store Management](./US-08-store-management.md) - Store catalog, unified store page (`/stores/$storeId`, `GROCERUN-6`), and section management (add/remove/drag-reorder)

### ⚠️ Partially Implemented
- [US-7: Dashboard Experience](./US-07-dashboard-experience.md) - Active lists dashboard (archived lists pending)
- [US-10: Settings & Preferences](./US-10-settings-preferences.md) - Settings page with household management (profile/theme pending)

### 🔲 Planned
- [US-1: Autocomplete](./US-01-autocomplete.md) - Smart item suggestions with fuzzy matching
- [US-2: Common Items](./US-02-common-items.md) - "My Usuals" list creation workflow
- [US-5: Mobile Quantity Editing](./US-05-mobile-quantity-editing.md) - Touch-friendly quantity controls
- [US-9: Shopping Lifecycle](./US-09-shopping-lifecycle.md) - Planning/Shopping/Archived state machine

### 🔲 Deferred
- [US-4: In-Trip Configuration](./US-04-in-trip-config.md) - Section corrections during shopping (requires US-8 section management)

## Status Legend

- ✅ **IMPLEMENTED** - Feature complete with test coverage
- ⚠️ **PARTIALLY IMPLEMENTED** - Core functionality complete, some features pending
- 🔲 **PLANNED** - Design complete, implementation pending
- ❌ **DEPRECATED** - Story superseded or cancelled

## Recent Changes

- **GROCERUN-64 (Aug 2026):** Exclusive shopping lock removed — any household member can now edit PLANNING/SHOPPING lists. US-9 (Shopping Lifecycle) should reflect collaborative editing semantics when implemented.
- **GROCERUN-69 (Aug 2026):** Auth consolidation under `core/auth/` facade — merged. May affect US-10 (Settings) profile editing scope. The 3 CRITICAL review findings were resolved before merge.

## Related Documentation

- [Test Scenarios (Archived)](../../archive/test-scenarios.md) - Historical E2E test definitions (superseded by ADR 008)
- [Product Evolution Spec](../product-evolution-spec.md) - Overall product roadmap
- [Architecture Simplification Path](../architecture-simplification-implementation-path.md) - Active programme playbook
- [Project Status](../PROJECT-STATUS.md) - Current project state
- [Canonical Backlog](../BACKLOG.md) - Full in-repo ticket backlog

---

**Last Updated:** November 23, 2026