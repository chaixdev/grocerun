import { api } from "@/core/lib/api"
import { queryKeys } from "@/core/query"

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
 * Full active catalog for one store. The query is persisted by the shared
 * TanStack Query cache, so a previously visited store stays searchable offline
 * (AC-001) and offline adds can resolve a catalog match without a round-trip.
 */
export async function getStoreCatalog(
  queryClient: CatalogQueryClient,
  storeId: string,
): Promise<SearchResult[]> {
  return queryClient.fetchQuery({
    queryKey: queryKeys.items(storeId),
    queryFn: () => api.get<SearchResult[]>(`/items/store/${storeId}`),
  })
}

export async function searchItems(
  queryClient: CatalogQueryClient,
  storeId: string,
  query: string,
): Promise<SearchResult[]> {
  const items = await getStoreCatalog(queryClient, storeId)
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
): Promise<SearchResult[]> {
  const items = await getStoreCatalog(queryClient, storeId)

  return items
    .filter((item) => item.purchaseCount >= threshold)
    .sort((a, b) => (
      b.purchaseCount - a.purchaseCount || a.name.localeCompare(b.name)
    ))
    .slice(0, limit)
}
