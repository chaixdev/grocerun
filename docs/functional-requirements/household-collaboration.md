# Household Collaboration Functional Requirements

Observable behaviours for shared household spaces, membership, and invitations.

## GRO-FR-001: Household Ownership and Lifecycle

Users organize stores and shopping lists inside shared households, with a single owner controlling destructive household changes.

**Acceptance criteria**

1. Given an authenticated user creates a household with a valid name, when saved, then the user becomes both its `owner` and a member.
2. Given a household owner renames the household, when saved, then all household members see the updated name.
3. Given a household has only the owner remaining as a member, when the owner deletes the household, then the household and all its stores, sections, items, and lists are deleted.
4. Given a household still has other members, when the owner attempts to delete it, then deletion is rejected.

**Source:** `apps/server/src/households/households.service.ts`, `apps/server/src/shared/cascade-soft-delete.ts`, `apps/server/test/smoke/soft-delete.spec.ts`

## GRO-FR-002: Household Invitations

Household owners generate single-use, expiring invitation codes for others to join.

**Acceptance criteria**

1. Given a household owner requests an invitation, when created, then a unique `ACTIVE` token is issued with a bounded expiration timestamp (`INVITATION_TIMEOUT_MINUTES`, default 24 hours).
2. Given an authenticated user submits an `ACTIVE`, unexpired invitation token, when accepted, then the user joins the household and the invitation transitions to `COMPLETED`.
3. Given an invitation is expired or revoked, when a user attempts to join with it, then access is rejected and expired invites transition to `EXPIRED`.
4. Given an owner revokes an `ACTIVE` invitation, when later submitted, then it cannot be used to join.

**Source:** `apps/server/src/invitations/invitations.service.ts`, `apps/web/src/features/households/hooks/useInvitations.ts`, [`household-invitation-lifecycle.md`](../technical-design/household-invitation-lifecycle.md)

## GRO-FR-003: Leaving a Household

Non-owner members can leave a household and immediately lose access to its stores and lists.

**Acceptance criteria**

1. Given a non-owner member leaves a household, when the action succeeds, then their membership is removed and the household's stores, items, and lists disappear from their view.
2. Given a user's household membership is removed while signed in on another client, when the revocation event arrives, then local cached data for that household is cleared from that client.

**Source:** `apps/server/src/households/households.service.ts`, `apps/web/src/core/rxdb/household-cleanup.ts`, `apps/server/test/sync/sse-notify.spec.ts`

## GRO-FR-004: Cross-Household Access Isolation

Users can read and mutate only data belonging to households in which they are active members.

**Acceptance criteria**

1. Given an authenticated user requests or mutates a household, store, section, item, or list outside their active memberships, when evaluated, then the system rejects the operation as forbidden (`403`) without leaking resource existence (`404`).

**Source:** `apps/server/src/shared/access.service.ts`, `apps/server/test/auth/household-access.spec.ts`
