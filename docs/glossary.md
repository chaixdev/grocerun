# Glossary

Canonical terminology for Grocerun domain concepts and SDDLC documentation. Technical and user-facing docs should use these terms consistently.

## Domain & Technical Terms

**AccountKey:** Deterministic OIDC subject identifier (`sub`) scoping a user's local RxDB database (`grocerun-{accountKey}-v9`) so switching accounts on a shared browser isolates local IndexedDB state.

**Active List:** The single non-completed `List` (`PLANNING` or `SHOPPING`) permitted per `Store` at a time.

**AssumedMasterState:** The revision snapshot RxDB sends during push replication so the server can detect concurrent edits (`CONCURRENT_EDIT`) or stale local state.

**Checkpoint:** Composite `{ updatedAt, id }` sync cursor used by pull replication to paginate server changes deterministically without skipping rows sharing a timestamp.

**Collaborative Shopping:** Grocerun's concurrency rule (`GROCERUN-64`) allowing any household member to edit a `PLANNING` or `SHOPPING` list simultaneously without an exclusive shopper lock; `COMPLETED` lists are immutable.

**Conflict Document:** Structured row returned by a server sync push handler (including tombstone `_deleted: true` and conflict reason such as `LIST_COMPLETED`, `MEMBERSHIP_REVOKED`, `DELETED`, `CONCURRENT_EDIT`, or `DUPLICATE`) instead of throwing HTTP errors.

**Household:** Primary collaboration and authorization boundary owning `Store`s, member `User`s, and `Invitation`s (`ownerId` + `HouseholdMember`).

**HOUSEHOLD_REMOVED:** Targeted SSE event emitted when a member leaves or is removed from a household so clients tear down that household's local subtree.

**Invitation:** Single-use household invite (`ACTIVE`, `COMPLETED`, `EXPIRED`, `REVOKED`) using status lifecycle instead of soft-delete flags.

**Item:** Store-scoped catalog product (`[storeId, name]` unique among active rows) holding default `sectionId`, `unit`, `purchaseCount`, and `lastPurchased`. Push-enabled in RxDB.

**List:** Single shopping trip for one `Store` with lifecycle `PLANNING → SHOPPING → COMPLETED` (also `SHOPPING → PLANNING` via cancel, or `PLANNING → COMPLETED`). Pull-only in RxDB; mutated via REST.

**ListItem:** Join record between `List` and `Item` storing `quantity`, `unit`, `isChecked`, and `purchasedQuantity`. Push-enabled in RxDB.

**Local-First Collection:** RxDB collection (`item`, `listItem`) supporting optimistic client writes in IndexedDB plus push/pull replication.

**Mobile Restoration Cache:** Bounded `localStorage` fallback (`token-cache.ts`) storing the last valid ID token with a `60s` expiry skew and `30s` logout re-seed block to survive Android OIDC restoration failures.

**RESYNC / SYNC_CHANGED:** Scoped SSE events instructing connected household clients which RxDB collection(s) to pull immediately.

**Restore-on-Create:** Transactional pattern that revives a matching soft-deleted `Item` or `ListItem` row instead of inserting a duplicate, preserving primary-key continuity for RxDB sync.

**Section:** Ordered aisle/category belonging to a `Store` (`order` integer) used to group items while planning and shopping.

**Server-Authoritative Collection:** RxDB collection (`household`, `store`, `section`, `list`) that is pull-only locally and mutates exclusively through REST endpoints.

**Soft-Delete:** Domain deletion pattern setting `deleted: true` and `deletedAt` while keeping rows queryable as tombstones for sync convergence across `Household`, `Store`, `Section`, `Item`, `List`, and `ListItem`.

**Store:** Physical grocery location belonging to a `Household`, owning its own `Section`s, `Item` catalog, and `List`s.

**Tombstone Window:** Maximum offline retention interval (`30` days in `apps/server/src/sync/sync-helpers.ts:4`; `GROCERUN-68` targeted `15` days) after which stale client checkpoints must rebase via full re-pull rather than relying on incremental tombstones.

## Documentation & Workflow Terms

**ADR (`GRO-ADR-NNN`):** Durable record of an architectural decision, alternatives, and consequences; superseded in place, never deleted.

**Constraint:** Non-functional limit, runtime invariant, or binding prior decision that constrains technical designs (`docs/constraints/`).

**External Guide (`wiki/`):** Public-facing product or self-hosting documentation (`wiki/user-guide/app-features.md`, `wiki/deployment/self-hosting.md`), distinct from internal engineering `docs/`.

**Functional Requirement (`GRO-FR-NNN`):** Stack-independent observable behaviour of the application (`docs/functional-requirements/`).

**Spec Workspace (`specs/<YYYYMMDD>-<slug>/`):** Per-task folder holding living `spec.md`, `plan.md`, and `code-review.md` artefacts.

**Technical Design:** Feature-level engineering description of how implemented code works, grounded in `file:line` citations (`docs/technical-design/`).
