# US-8: Store Catalog & Configuration

> *"As a user, I want to manage where I shop and how those stores are laid out."*

## Status
✅ **IMPLEMENTED** (Updated via `GROCERUN-6`)

## Goal
Provide a catalog view to manage stores and a unified configuration interface to customize store details and section layouts.

## Implementation Status

### ✅ Completed Features
- **Catalog View**: `/stores` page lists all stores, grouped by household
- **Store Card**: Displays store name, location; tapping card opens store details/config (`GROCERUN-5`)
- **Unified Store Detail & Config**: `/stores/$storeId` single page with inline name/location edit, sections management, store lists, and collapsed delete confirmation (`GROCERUN-6`)
- **Section Management UI**: Add, remove, inline rename, and drag-reorder sections (`SectionList.tsx`)
- **Authorization**: Household-scoped access enforced via `AccessService` and RxDB pull sync

### 🔲 Follow-up Enhancements (Tracked in `BACKLOG.md`)
- Store images/photos (`imageUrl` advanced field exists; full media infra tracked under `GROCERUN-53`/`14`)
- Per-store and -section item ordering (`GROCERUN-7`)
- Household-level multi-store item catalog (`GROCERUN-13`)

## Technical Implementation

**Backend:**
- Schema: `Store` & `Section` tables with household/store relations (`apps/server/prisma/schema.prisma`)
- Modules: `StoresModule`, `SectionsModule` (`apps/server/src/stores/`, `apps/server/src/sections/`)

**Frontend:**
- Route: `apps/web/src/routes/stores_.$storeId.tsx` + `stores.tsx`
- Feature components: `apps/web/src/features/stores/components/` (`StoreDirectory/`, `SectionList.tsx`, `StoreForm.tsx`)
- State: RxDB local-first reads + NestJS REST mutations

## Related Documentation
- [Test Scenarios (Archived)](../../archive/test-scenarios.md)
- [Domain Model](../../../wiki/architecture/domain-model.md)
- [Canonical Backlog](../BACKLOG.md)

---

**Last Updated:** November 23, 2026
