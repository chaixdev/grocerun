import { useQuery } from "@tanstack/react-query"
import { api } from "@/core/lib/api"
import { queryKeys } from "@/core/query"
import { applyCatalogOverlay } from "@/core/outbox"
import type { OutboxCommand } from "@/core/outbox/types"

export interface SearchResult {
  id: string
  name: string
  sectionId: string | null
  defaultUnit: string | null
  purchaseCount: number
}

type CatalogQueryClient = {
  fetchQuery: <T>(options: {
    queryKey: readonly unknown[]
    queryFn: () => Promise<T>
  }) => Promise<T>
}

/**
 * Shared query options for one store's full catalog. De-duplicates the
 * prefetch done by `useListDetail`/`useStore` with the on-demand autocomplete
 * fetch so both warm the same persisted cache entry (AC-001).
 */
export function storeCatalogQueryOptions(storeId: string) {
  return {
    queryKey: queryKeys.items(storeId),
    queryFn: () => api.get<SearchResult[]>(`/items/store/${storeId}`),
  }
}

/**
 * Warms (and subscribes to) a store catalog so a previously visited store stays
 * searchable offline. Safe to call with an unknown store: the query stays
 * disabled until the owning list/store detail resolves.
 */
export function useStoreCatalog(storeId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.items(storeId ?? ""),
    queryFn: () => api.get<SearchResult[]>(`/items/store/${storeId}`),
    enabled: Boolean(storeId),
  })
}

/**
 * Full active catalog for one store. The query is persisted by the shared
 * TanStack Query cache, so a previously visited store stays searchable offline
 * (AC-001) and offline adds can resolve a catalog match without a round-trip.
 */
export async function getStoreCatalog(
  queryClient: CatalogQueryClient,
  storeId: string,
  pending: readonly OutboxCommand[] = [],
): Promise<SearchResult[]> {
  const items = await queryClient.fetchQuery(storeCatalogQueryOptions(storeId))
  // Project queued offline adds/edits so a freshly added item is searchable
  // before the server confirms it (AC-004).
  return applyCatalogOverlay(items, pending) ?? items
}

export async function searchItems(
  queryClient: CatalogQueryClient,
  storeId: string,
  query: string,
  pending: readonly OutboxCommand[] = [],
): Promise<SearchResult[]> {
  const items = await getStoreCatalog(queryClient, storeId, pending)
  const needle = query.trim().toLowerCase()

  return items
    .filter((item) => item.name.toLowerCase().includes(needle))
    .sort((a, b) => (
      b.purchaseCount - a.purchaseCount || a.name.localeCompare(b.name)
    ))
    .slice(0, 10)
}

export async function getTopItemsForStore(
  queryClient: CatalogQueryClient,
  storeId: string,
  limit = 5,
  threshold = 1,
  pending: readonly OutboxCommand[] = [],
): Promise<SearchResult[]> {
  const items = await getStoreCatalog(queryClient, storeId, pending)

  return items
    .filter((item) => item.purchaseCount >= threshold)
    .sort((a, b) => (
      b.purchaseCount - a.purchaseCount || a.name.localeCompare(b.name)
    ))
    .slice(0, limit)
}
