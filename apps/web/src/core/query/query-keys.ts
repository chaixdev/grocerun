/**
 * Account-scoped TanStack Query key tree.
 *
 * Every key is prefixed with the single `grocerun` root so the persisted
 * account store, foreground SSE invalidator, and logout/revocation purge can
 * address the whole cache or a household subtree without guessing shapes.
 */

import type { QueryClient } from '@tanstack/react-query'

const ROOT = ['grocerun'] as const

export const queryKeys = {
  all: ROOT,
  users: () => [...ROOT, 'users'] as const,
  me: () => [...ROOT, 'users', 'me'] as const,
  households: () => [...ROOT, 'households'] as const,
  household: (householdId: string) => [...ROOT, 'households', householdId] as const,
  householdOverview: () => [...ROOT, 'household-overview'] as const,
  /** All stores, or the stores belonging to one household. */
  stores: (householdId?: string) => householdId
    ? [...ROOT, 'stores', 'by-household', householdId] as const
    : [...ROOT, 'stores'] as const,
  store: (storeId: string) => [...ROOT, 'stores', 'detail', storeId] as const,
  sections: (storeId?: string) => storeId
    ? [...ROOT, 'sections', storeId] as const
    : [...ROOT, 'sections'] as const,
  items: (storeId?: string) => storeId
    ? [...ROOT, 'items', storeId] as const
    : [...ROOT, 'items'] as const,
  lists: (storeId?: string) => storeId
    ? [...ROOT, 'lists', 'by-store', storeId] as const
    : [...ROOT, 'lists'] as const,
  list: (listId: string) => [...ROOT, 'lists', 'detail', listId] as const,
  listItems: (listId: string) => [...ROOT, 'lists', 'detail', listId, 'items'] as const,
  invitations: () => [...ROOT, 'invitations'] as const,
} as const

export const SYNC_COLLECTIONS = [
  'section',
  'item',
  'list',
  'listItem',
  'store',
  'household',
] as const

export type SyncCollectionName = (typeof SYNC_COLLECTIONS)[number]

const syncCollectionNameSet = new Set<string>(SYNC_COLLECTIONS)

export function isSyncCollectionName(value: unknown): value is SyncCollectionName {
  return typeof value === 'string' && syncCollectionNameSet.has(value)
}

/**
 * Translate a server `SYNC_CHANGED` collection list into the query-key roots
 * that must be invalidated. Broad roots intentionally cover nested detail
 * keys, so a `list` change also refreshes `queryKeys.list(id)`.
 */
export function syncCollectionQueryKeys(
  collection: SyncCollectionName,
): readonly (readonly unknown[])[] {
  switch (collection) {
    case 'household':
      return [queryKeys.households(), queryKeys.householdOverview()]
    case 'store':
      return [queryKeys.stores(), queryKeys.householdOverview()]
    case 'section':
      return [queryKeys.sections(), queryKeys.stores(), queryKeys.householdOverview()]
    case 'item':
      return [queryKeys.items(), queryKeys.sections()]
    case 'list':
      return [queryKeys.lists()]
    case 'listItem':
      return [queryKeys.lists(), queryKeys.items()]
  }
}

export function invalidateSyncCollections(
  queryClient: QueryClient,
  collections: readonly SyncCollectionName[],
): void {
  const roots = collections.flatMap((collection) => syncCollectionQueryKeys(collection))
  for (const queryKey of roots) {
    void queryClient.invalidateQueries({ queryKey })
  }
}

/**
 * Durable teardown for a revoked/left/deleted household (AC-009). Removes the
 * household record, its stores, and the household overview instead of merely
 * marking them stale, so revoked data can never be rendered from cache.
 */
export function purgeHouseholdQueries(
  queryClient: QueryClient,
  householdId: string,
): void {
  queryClient.removeQueries({ queryKey: queryKeys.household(householdId) })
  queryClient.removeQueries({ queryKey: queryKeys.stores(householdId) })
  queryClient.removeQueries({ queryKey: queryKeys.householdOverview() })
}
