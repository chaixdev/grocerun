# US-3: Household Collaboration

> *"As a user, I want to have a common view on lists for my household."*

## Status
✅ **IMPLEMENTED** (January 2026)

## Goal
Enable multiple household members to share stores and lists, with real-time updates during shopping.

## Implementation Status

### ✅ Completed Features
- **Generate Invite**: Users can generate single-use invitation tokens via Settings page
- **Share Invite**: Token is displayed in a copyable input field
- **Join Household**: Users paste token in Settings → "Enter invitation code" → confirm dialog
- **Validation**: System enforces token expiration (24h default, configurable) and one-time use
- **Visibility**: New members immediately see shared stores and lists
- **Household Roles**: Users can be owners or members of households
- **Leave Household**: Members can leave households they don't own
- **Real-Time Sync**: Live household updates via SSE + RxDB pull replication

## Test Coverage

**E2E Tests** (`apps/e2e/tests/`):
- **Collaborative shopping & multi-user sync** (`shopping-journey.spec.ts`)
- **Account-scoped local isolation** (`account-switch.spec.ts`)

## Technical Implementation

**Backend:**
- Schema: `Invitation` table with token, household, expiration
- Modules: `InvitationsModule`, `HouseholdsModule`, `SyncModule` (SSE broadcast)
- See: [ADR-003: JWT Authentication](../../../wiki/adr/003-jwt-authentication.md)

**Frontend:**
- Component: `InvitationManager` (`apps/web/src/features/households/components/Invitations/`)
- Location: Embedded in Settings page (`/settings`)
- Flow: Invitation management happens within settings, not dedicated `/invite/[token]` route

## Related Documentation
- [Household Invitation System Design (Archived)](../../archive/household-invitation-system.md)
- [Test Scenarios (Archived)](../../archive/test-scenarios.md)
- [Phase 2 Migration Plan (Archived)](../../archive/phase-migration/PHASE-2-MIGRATION.md)

---

**Last Updated:** November 23, 2026
