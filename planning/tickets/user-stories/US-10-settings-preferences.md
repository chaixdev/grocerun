# US-10: Settings & Preferences

> *"As a user, I want to manage my account and application preferences."*

## Status
⚠️ **PARTIALLY IMPLEMENTED** (Updated June 2026)

## Goal
Provide a settings area for user profile management, theme preferences, and household management.

## Implementation Status

### ✅ Completed Features
- **Settings Page**: `/settings` route implemented
- **Household Management**: 
  - View all households (owner/member badge)
  - Create new households
  - Generate invitation codes
  - Join households via invitation code
  - Leave households (for members)
  - Rename households (for owners)
  - Delete households (for owners, if no other members)
- **Sign Out**: Secure logout with session destruction
- **Protected Access**: Settings page requires authentication
- **Theme Toggle**: Dark/light/system mode via `next-themes` (`ModeToggle` component, `ThemeProvider` in root layout)

### 🔲 Pending Features
- Profile editing (name, avatar)
- Additional preferences (language, notifications, etc.)

## Test Coverage

**E2E Tests:**
- **AUTH-004** (apps/e2e/tests/auth/logout.spec.ts):
  - Logout from settings page
  - Session destruction validation
- **AUTH-006** (apps/e2e/tests/auth/protected-routes.spec.ts):
  - `/settings` redirects unauthenticated users to login
- **STORE-005, STORE-006** (apps/e2e/tests/stores/authorization.spec.ts):
  - Invitation flow via settings page
  - Household leaving via settings page

## Technical Implementation

**Implementation:**
- Route & components: `apps/web/src/routes/settings.tsx`, `apps/web/src/features/households/components/Invitations/`
- Auth & session facade: `apps/web/src/core/auth/` (`GROCERUN-69`)
- See: [ADR-003: JWT Authentication](../../../wiki/adr/003-jwt-authentication.md)

## Related Documentation
- [Test Scenarios (Archived)](../../archive/test-scenarios.md)
- [Household Invitation System (Archived)](../../archive/household-invitation-system.md)

---

**Last Updated:** November 23, 2026
