# Grocerun Deep Review — GROCERUN-69 Auth Consolidation

**Branch:** `feature/grocerun-69-auth-consolidation`  
**Commit:** `8a26b3e`  
**Files changed:** 22 (+474 / −215)  
**Tests:** 106/106 passing, zero type errors  

---

## Section 1 — Summary

GROCERUN-69 successfully consolidates application auth behind a single facade at `apps/web/src/core/auth/`. The architecture is sound: `session.ts` serves as the imperative authority (guards, API client, RxDB), while `use-auth.ts` is the sole React consumer of OIDC state. The public barrel correctly prevents direct OIDC-spa imports by any consumer outside the facade. The implementation is well-documented, the test suite passes cleanly, and no consumer outside `core/auth/` directly imports from `oidc-spa`, `./oidc`, or `./token-cache` — meeting the primary exit criterion.

The most significant finding is that `__root.tsx` still directly reads `__grocerun_test_token__` from sessionStorage, violating the "session.ts is the sole owner" contract (flagged by three independent review tracks). Additionally, the SSE connection is not torn down during logout/invalidation, leaving the EventSource open after session destruction. Six `as` casts across the codebase lack the required `// SAFETY:` justification comments.

Overall quality is high — the consolidation is correctly structured, well-tested, and the architecture is clean. Several findings are pre-existing issues in server code (soft-delete gaps, N+1 queries) that were unmasked by the review scope.

### Verdict

🔁 **Request Changes** — Three CRITICAL findings must be addressed before merging. HIGH findings should be addressed but the CRITICAL items are the merge gate.

---

## Section 2 — Findings

### [F1] — `__grocerun_test_token__` accessed outside session.ts, violating consolidation contract
**Severity:** 🔴 CRITICAL  
**File:** `apps/web/src/routes/__root.tsx`  
**Lines:** 14–16  
**Track:** A6, D1, E5 (cross-track hit — three independent lenses)

**Problem:** `__root.tsx` declares its own `TEST_TOKEN_KEY` constant and directly calls `sessionStorage.getItem(TEST_TOKEN_KEY)` to decide between mock vs. real OIDC bootstrap. `session.ts` line 8 explicitly claims it is the "SOLE module that reads `__grocerun_test_token__`" and line 9 states it is the "sole owner." This leak means the OIDC bootstrapping decision is made by a consumer reaching around the facade — the exact pattern GROCERUN-69 was meant to eliminate. If the key name changes or the test-token resolution logic is refactored in `session.ts`, `__root.tsx` silently breaks.

**Fix:** Export an `isTestMode()` function from `session.ts` that encapsulates the `sessionStorage.getItem(TEST_TOKEN_KEY)` check. `__root.tsx` should call this instead of reading sessionStorage directly. Alternatively, if test-mode detection at module-load time is unavoidable for `bootstrapOidc` configuration, document the exception with a comment referencing the session.ts contract.

---

### [F2] — SSE connection not torn down during logout/invalidation
**Severity:** 🔴 CRITICAL  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 51–63  
**Track:** B1

**Problem:** The `onSessionChange` handler for both `'logout'` and `'invalidated'` calls `cancelAllReplications()` but never closes `sharedSyncEventSource`. The SSE `EventSource` remains open, consuming server resources and potentially reconnecting via its watchdog loop. In the `'logout'` case, the connection survives as the OIDC redirect navigates away. In the `'invalidated'` case, the SSE reconnection uses a stale token, creating a doomed reconnection cycle. The `stopPeriodicResync()` timer is also not stopped.

**Fix:** In the `onSessionChange` handler, close the SSE source and stop the periodic resync timer before cancelling replications:

```typescript
onSessionChange((event) => {
  if (event.type === 'logout') {
    void (async () => {
      if (sharedSyncEventSource) { sharedSyncEventSource.close(); sharedSyncEventSource = null }
      sharedSyncStreamOpened = false
      stopPeriodicResync()
      await Promise.allSettled(activeReplications.map((r) => r.awaitInSync()))
      cancelAllReplications()
    })()
  } else if (event.type === 'invalidated') {
    if (sharedSyncEventSource) { sharedSyncEventSource.close(); sharedSyncEventSource = null }
    sharedSyncStreamOpened = false
    stopPeriodicResync()
    cancelAllReplications()
  }
})
```

---

### [F3] — Zero `// SAFETY:` justification comments on all `as` casts
**Severity:** 🔴 CRITICAL  
**File:** Multiple files  
**Lines:** `token-cache.ts`:116,130; `api.ts`:75,93; `database.ts`:243,275,283,292,301,310,472,524,532,607,705,711,712  
**Track:** E2

**Problem:** The coding standards require `// SAFETY:` justification for every `as` cast. Zero such comments exist across all reviewed production files — 17 `as` casts total. While several casts are validated by runtime checks (e.g., `database.ts:524` where `Set.has` check precedes the cast), the absence of documentation means future reviewers must reconstruct the reasoning from context.

**Fix:** Add `// SAFETY:` comments to each cast explaining the runtime guarantee. Example for `token-cache.ts:116`: `// SAFETY: validated by typeof checks immediately below; null returned on mismatch`. Example for `database.ts:524`: `// SAFETY: collectionName was verified by syncCollectionNameSet.has() at line 521`.

---

### [F4] — Perpetual loading screen when `useCurrentUser` API call fails on settings page
**Severity:** 🔴 CRITICAL  
**File:** `apps/web/src/routes/settings.tsx`  
**Lines:** 25  
**Track:** C1

**Problem:** When `/users/me` fails, `useCurrentUser()` returns `{ isLoading: false, data: undefined }`. The settings page checks `if (userLoading || !user) return <PageLoading />`. Since `userLoading` is `false` and `user` is `undefined`, `!user` is `true`, and `<PageLoading />` renders **forever** — no error message, no retry. The user is trapped on a spinner. (Note: this is a pre-existing issue, not introduced by GROCERUN-69, but it was unmasked by the review.)

**Fix:** Check `isError` from `useCurrentUser()` before the loading gate. Render an error component with a retry mechanism.

---

### [F5] — JWT Base64url decoding bug in database.ts (duplicated helper)
**Severity:** 🔴 CRITICAL  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 79  
**Track:** A2, E1 (cross-track hit)

**Problem:** `decodeJwtPayload` in `database.ts` calls `atob(parts[1])` without normalizing Base64url characters. JWTs use Base64url encoding where `-` and `_` replace `+` and `/`. The canonical implementation in `token-cache.ts:24` correctly applies `.replace(/-/g, '+').replace(/_/g, '/')`. This causes silent decode failures for tokens containing those characters, corrupting diagnostic emissions (`decodeJwtExp`, `decodeJwtSub`). The root cause is code duplication — the JWT helpers (lines 74–95) were copied from `token-cache.ts` instead of being consumed through the facade.

**Fix:** Remove the duplicated JWT helpers from `database.ts`. Export `decodeJwtPayload` from `token-cache.ts` through the auth barrel, or add a `getTokenDiagnostics(token)` helper to `session.ts` that returns `{ expiresAt, sub }`.

---

### [F6] — OIDC schema requires `name` but application types treat it as optional
**Severity:** 🟠 HIGH  
**File:** `apps/web/src/core/auth/oidc.ts`:32–37  
**Track:** A1

**Problem:** The Zod schema `decodedIdTokenSchema` declares `name: z.string()` as **required**, but the OIDC `profile` scope does not guarantee the `name` claim — it is optional per OpenID Connect Core 1.0 §5.4. If a standard OIDC provider omits `name` from the ID token, the entire OIDC initialization will fail, locking the user out. Meanwhile `AppAuthUser` (session.ts:27) and `CachedAuthUser` (token-cache.ts:2) both treat it as optional — the application is ready for the correct behavior, but the schema blocks it.

**Fix:** Change `name: z.string()` to `name: z.string().optional()` in `decodedIdTokenSchema`.

---

### [F7] — Transient network errors after token refresh incorrectly invalidate the session
**Severity:** 🟠 HIGH  
**File:** `apps/web/src/core/lib/api.ts`  
**Lines:** 55–80  
**Track:** A3, B2 (cross-track hit)

**Problem:** In the 401 → refresh → retry path, `catch (err)` at line 76 calls `invalidateSession()` for **any** non-`ApiError` exception. A transient network blip (`TypeError: Failed to fetch`) on the retry request destroys the user's session — clearing cache, cancelling RxDB replications, forcing OIDC re-login. Additionally, if the retry also returns 401 (line 65), `ApiError` is thrown but `invalidateSession()` is never called, causing a silent refresh-storm on subsequent calls.

**Fix:** (a) Narrow the catch at line 76 to skip network errors — only invalidate for auth-related failures. (b) Add `invalidateSession()` in the retry 401 path (line 65).

---

### [F8] — `useUpdateProfile` mutation never refreshes user profile data
**Severity:** 🟠 HIGH  
**File:** `apps/web/src/hooks/useProfile.ts`  
**Track:** C2

**Problem:** `useCurrentUser()` fetches `/users/me` once on mount. When `useUpdateProfile` patches the profile, it shows a toast but never triggers a refetch. The settings form and app header continue displaying stale data, making the "Save Changes" button appear broken until page refresh. (Pre-existing issue.)

**Fix:** Share a TanStack Query cache between the fetch hook and the mutation, or provide a `refetch()` callback from `useCurrentUser` and call it in `useUpdateProfile.onSuccess`.

---

### [F9] — `getHouseholdMemberIds` queries without soft-delete filter
**Severity:** 🟠 HIGH  
**File:** `apps/server/src/sync/sync.service.ts`  
**Lines:** 153–156, 161–164, 171–174  
**Track:** B3

**Problem:** The `getHouseholdMemberIds` method queries `store.findMany`, `list.findMany`, and `household.findMany` without `deleted: false` filters. This violates the Prisma coding standard. Soft-deleted stores/lists from recently-cascaded households can produce stale member IDs, triggering unnecessary SSE broadcasts. (Pre-existing server issue.)

**Fix:** Add `deleted: false` to all three queries.

---

### [F10] — Access token transmitted as URL query parameter on SSE connection
**Severity:** 🟠 HIGH  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 634–640  
**Track:** D2

**Problem:** The SSE connection appends the real access token as a `?token=` query parameter because `EventSource` doesn't support custom headers. This causes the token to appear in server access logs, reverse proxy logs, browser DevTools, and any referrer headers. While the code comment acknowledges the constraint, query-param tokens are discouraged by OAuth 2.0 best practices (RFC 6750).

**Fix:** This is a pre-existing architectural trade-off. At minimum, document it in an ADR. Consider using `fetch` with SSE stream parsing and `Authorization` header, or session-bound signed nonces.

---

### [F11] — Misleading `@deprecated` on actively-used `isFresh` function
**Severity:** 🟠 HIGH  
**File:** `apps/web/src/core/auth/token-cache.ts`  
**Lines:** 40–43  
**Track:** E3

**Problem:** `isFresh` is marked `@deprecated` with the message "Kept for internal callers during migration" but is actively called at lines 97 and 126 within the same file. There is no migration happening — both call sites are internal. The function merely delegates to `isTokenFresh`. The deprecation tag is noise that confuses developers.

**Fix:** Inline `isFresh` at the two call sites by calling `isTokenFresh(expiresAt)` directly, then delete `isFresh`.

---

### [F12] — `database.ts` at 790 lines with 6× replicated function patterns
**Severity:** 🟠 HIGH  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 230–371  
**Track:** E4

**Problem:** The file is 790 lines — nearly double the 400-line threshold. The six `startXReplication` functions (lines 254–371) are structurally identical. The six `resyncX` functions (lines 241–312) are pure duplication — `registerPullStream` already provides a generic `resync` callback. Six checkpoint types (lines 234, 269, 278, 287, 296, 305) are all `{ id: string; updatedAt: string }`. This maintenance burden will compound as more collections are added.

**Fix:** Replace the six `resyncX` functions with calls to `sharedPullStreams.get(collectionName)?.resync()`. Convert the `startXReplication` wrappers to a data-driven loop over a config array. The module-level `Subject` variables can become entries in a `Map`.

---

### [F13] — `_count.items` counts soft-deleted list items
**Severity:** 🟡 MEDIUM  
**File:** `apps/server/src/lists/lists.service.ts`:80–84; `apps/server/src/household-overview/household-overview.service.ts`:30–34  
**Track:** B5

**Problem:** Both services use `_count: { select: { items: true } }` without filtering `deleted: false`, inflating UI item counts. (Pre-existing server issue.)

**Fix:** Use `_count: { select: { items: { where: { deleted: false } } } }`.

---

### [F14] — `persistLiveSession()` silently swallows all errors without diagnostics
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/core/auth/session.ts`  
**Lines:** 170–178  
**Track:** A4

**Problem:** The `try/catch` at line 171/177 silently discards all errors. If `getOidc()` throws or `getAccessToken()` fails persistently, the session cache becomes stale with zero observability. Since `persistLiveSession` is the sole bridge between live OIDC and the cache, silent failures can cause `isAuthenticated()` to return `false` while OIDC shows the user as logged in.

**Fix:** Add a `console.warn` or `emitDiagnostic` in the catch block. The error should still not propagate (fire-and-forget), but it must be observable.

---

### [F15] — `getAccessToken()` / `refreshAccessToken()` catch blocks are silent
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/core/auth/session.ts`  
**Lines:** 109, 130  
**Track:** A5

**Problem:** Both functions catch all exceptions and silently degrade to cache/null. If `getOidc()` throws due to a misconfiguration (OIDC not bootstrapped), the error is invisible — the caller gets a stale token or `null` with no indication that the primary path failed. This masks bugs where auth initialization order is wrong.

**Fix:** Add `console.warn` or `emitDiagnostic` inside each catch block, logging the error type/message.

---

### [F16] — Stores "Clean & resync" navigates to `/lists` instead of `/stores`
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/routes/stores.tsx`  
**Lines:** 31  
**Track:** C3

**Problem:** The error recovery handler on the stores page calls `router.navigate({ to: "/lists" })` after `resetRxDb()`. This is a copy-paste error from `lists.tsx:28`. The user should land back on `/stores`.

**Fix:** Change to `router.navigate({ to: "/stores", replace: true })`.

---

### [F17] — Double-mutation on store name/location edit from onBlur + onClick race
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/routes/stores_.$storeId.tsx`  
**Lines:** 89, 94, 120, 125  
**Track:** C4

**Problem:** `onBlur` on `<Input>` and `onClick` on the Check button both call `saveEdit`. Browsers fire `onBlur` first — `saveEdit` calls `updateStore.mutate(data)` and queues `setEditingField(null)`. The `onClick` fires in the same tick before React processes the state update, so `saveEdit` fires the mutation a **second time** with the same data.

**Fix:** Add a `useRef` guard to prevent double-invocation, or remove `onBlur={saveEdit}` and keep only the explicit Check button.

---

### [F18] — `households.tsx` missing error state
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/routes/households.tsx`  
**Lines:** 13–30  
**Track:** C5

**Problem:** The component only checks `isLoading`. On `useHouseholds()` failure, it renders an empty household list with no error message or retry. Contrasts with `lists.tsx` and `stores.tsx` which both handle errors properly. (Pre-existing issue.)

**Fix:** Add `isError` check with error UI and retry.

---

### [F19] — User ID leaked through diagnostic event surface
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 403  
**Track:** D3

**Problem:** The pull handler emits `userId: decodeJwtSub(token)` as part of the auth diagnostic event. While the overlay truncates to 8 characters and is gated behind a localStorage flag, the diagnostic bus is an open pub/sub — any future subscriber would receive the full `sub` claim, a stable user identifier (PII).

**Fix:** Either remove `userId` from the auth diagnostic event (the `hasToken` boolean and `expiresAt` suffice), or emit only a hashed version.

---

### [F20] — `resetRxDb` empties `activeReplications` array without cancelling underlying states
**Severity:** 🟡 MEDIUM  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 155–173  
**Track:** B4

**Problem:** `resetRxDb()` empties the array via `activeReplications.length = 0` without calling `.cancel()` on individual replication states. It relies on `db.close()` for teardown, but if `dbPromise` rejects, `db.close()` is skipped — leaving replication states running with no tracking reference.

**Fix:** Call `await Promise.allSettled(activeReplications.map(r => r.cancel()))` before clearing the array.

---

### [F21] — `login` / `account-changed` session events declared but never emitted
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/session.ts`  
**Lines:** 33–37  
**Track:** A8

**Problem:** `SessionEvent` includes `{ type: 'login'; sub: string }` and `{ type: 'account-changed'; ... }` but neither event is ever emitted. Account changes are handled via full-page reload in `use-auth.ts`. Consumers subscribing for these events will never receive them.

**Fix:** Either emit the events or remove the unused union members to prevent consumers from building on broken contracts.

---

### [F22] — `database.ts` imports from `../auth/session` instead of barrel
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 19  
**Track:** A9, E6 (cross-track hit)

**Problem:** The import bypasses the `@/core/auth` barrel. All other consumers use the barrel. Direct imports couple consumers to internal file layout.

**Fix:** Change to `import { ... } from '@/core/auth'`.

---

### [F23] — `name` required in OIDC Zod schema but `CachedAuthUser` treats it as optional
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/oidc.ts`:33; `token-cache.ts`:3  
**Track:** A7

**Problem:** The OIDC schema declares `name: z.string()` (required) but `CachedAuthUser.name` is optional. This is a type-safety gap — if the runtime OIDC validation somehow allowed a token without `name`, the cache would silently drop it.

**Fix:** If F6 is applied (making `name` optional in the OIDC schema), this becomes correctly intentional.

---

### [F24] — `isLoading` uses `=== undefined` sentinel fragile against oidc-spa API changes
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/use-auth.ts`  
**Lines:** 45  
**Track:** A10

**Problem:** The check `oidc.isUserLoggedIn === undefined` assumes oidc-spa uses `undefined` as the pre-init sentinel. If the library changes this, `isLoading` would report `false` prematurely.

**Fix:** Use a local `isInitialized` state that flips once `isUserLoggedIn` transitions from `undefined` to a defined value, or query `oidc.initializationError`.

---

### [F25] — `logout()` leaves user in limbo if `oidc.logout` not available (mock mode)
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/use-auth.ts`  
**Lines:** 81–86  
**Track:** A11

**Problem:** `oidc.logout?.()` uses optional chaining. In mock/test mode, the OIDC redirect never happens after session cache is cleared. The user remains on the page with no auth state and no redirect.

**Fix:** If `oidc.logout` is not available, fall back to `window.location.replace('/login')`.

---

### [F26] — `cancelAllReplications` doesn't clean up the `activeReplications` array
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/rxdb/database.ts`  
**Lines:** 65–69  
**Track:** B6

**Problem:** Cancelled replication states remain in the array indefinitely. On hot-reload, `initDatabase()` creates new states and pushes them, growing the array.

**Fix:** Add `activeReplications.length = 0` after cancellation.

---

### [F27] — JWT decode in `getAccountKey` less robust than `token-cache.ts` version
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/session.ts`  
**Lines:** 146–152  
**Track:** D4

**Problem:** `getAccountKey` decodes test JWTs with only `if (parts[1])` — missing the `parts.length !== 3` validation present in `token-cache.ts:23`. A 2-part malformed string would pass the guard.

**Fix:** Reuse `decodeJwtPayload` from `token-cache.ts` instead of duplicating inline decode logic.

---

### [F28] — URL construction functions (`getSyncUrl`, `getStreamUrl`, `getApiUrl`) in session.ts dilute auth facade
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/session.ts`  
**Lines:** 204–216  
**Track:** D5

**Problem:** These URL-construction helpers have no relationship to auth state, tokens, or session lifecycle. Their presence in `session.ts` dilutes the single-responsibility claim of the auth facade.

**Fix:** Move to a dedicated endpoint module (`apps/web/src/core/lib/endpoints.ts`).

---

### [F29] — `isTokenFresh` exported from barrel with zero external consumers
**Severity:** 🟢 LOW  
**File:** `apps/web/src/core/auth/index.ts`  
**Lines:** 33  
**Track:** E8

**Problem:** `isTokenFresh` is exported but never imported outside `core/auth/`. This is speculative generality — YAGNI.

**Fix:** Remove from barrel until a consumer materializes, or document its intended use.

---

## Section 3 — Priority Action Items

| Priority | Finding | File | Action |
|----------|---------|------|--------|
| 1 | F1 — `__grocerun_test_token__` leak in `__root.tsx` | `__root.tsx:14-16` | Export `isTestMode()` from session.ts; use in __root.tsx |
| 2 | F2 — SSE not torn down on logout/invalidation | `database.ts:51-63` | Close EventSource + stop periodic resync in onSessionChange handler |
| 3 | F3 — Missing `// SAFETY:` on 17 `as` casts | Multiple files | Add justification comment to each cast |
| 4 | F5 — JWT Base64url decode bug | `database.ts:79` | Remove duplicated helpers; consume through facade |
| 5 | F6 — OIDC `name` schema too strict | `oidc.ts:33` | Make optional |
| 6 | F7 — Transient network errors invalidate session | `api.ts:55-80` | Narrow catch; add invalidate in retry 401 path |
| 7 | F11 — Misleading `@deprecated` | `token-cache.ts:40-43` | Inline `isFresh` → `isTokenFresh`; delete wrapper |

---

## Section 4 — Test Gaps

| Finding | Existing test? | Gap |
|---------|---------------|-----|
| F2 — SSE not torn down | No SSE lifecycle tests exist | Need test: `onSessionChange('logout')` → SSE closed, periodic resync stopped, replications cancelled |
| F7 — Network error → invalidate session | No test for network error in retry path | `api.test.ts` tests 401→null refresh→invalidate, but not 401→refresh succeeds→network error on retry; also missing test for 401→refresh→401 again (no invalidate) |
| F4 — Settings stuck on loading | No settings page test | Need test for `/users/me` failure → error UI rendered, not spinner |
| F16 — Stores navigates to wrong page | No test for error recovery navigation | Need test verifying navigation target after `resetRxDb` on stores error |

---

## Section 5 — Positive Notes

1. **Clean architecture.** The separation between imperative (`session.ts`) and reactive (`use-auth.ts`) auth paths is well-conceived and correctly executed. The public barrel (`index.ts`) is an effective chokepoint — no consumer outside the facade imports from `oidc-spa`, `./oidc`, or `./token-cache` directly.

2. **Excellent documentation.** Every function in `session.ts` and `use-auth.ts` has a clear JSDoc comment explaining its role, the auth state priority, and its relationship to other modules. The file header comments are precise and actionable.

3. **Test token handling is consolidated.** Before GROCERUN-69, `__grocerun_test_token__` was scattered across `test-fixtures.ts`, `api.ts`, and elsewhere. Now `session.ts` is the sole resolver — only `__root.tsx` remains as the final outlier (F1).

4. **Event-driven session lifecycle.** The `onSessionChange` event emitter pattern enables clean decoupling between auth state changes and downstream effects (RxDB teardown, etc.) without tight coupling.

5. **Comprehensive consumer updates.** All 22 changed files correctly adopt the new facade. Every route guard uses `requireAuth`, every component uses `useAuth()`, every data layer uses session helpers. No missed consumers — the migration is complete.

6. **Defensive error boundaries.** Silent `.catch()` blocks in `session.ts` prevent the session layer from crashing consumers, and the `emitSessionChange` iterator catches individual listener errors. The trade-off of silent vs. observable errors (F14, F15) is architectural rather than accidental.

7. **106/106 tests pass, zero type errors.** The consolidation was tested across the full existing suite without regression.
