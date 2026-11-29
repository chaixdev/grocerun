import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/core/lib/api'
import { queryKeys } from '@/core/query'
import { applyOutboxOverlay, useOutboxCommands } from '@/core/outbox'
import { useStoreCatalog } from './data-access'

// ----- Types -----

export interface List {
  id: string
  name: string
  createdAt: string
  _count: { items: number }
  status: string
}

export interface ListDetailItem {
  id: string
  name: string
  sectionId: string | null
  defaultUnit: string | null
  note: string | null
  purchaseCount?: number
}

export interface ListDetailListItem {
  id: string
  isChecked: boolean
  quantity: number
  unit: string | null
  purchasedQuantity: number | null
  item: ListDetailItem
}

export interface ListDetailSection {
  id: string
  name: string
  order: number
}

export interface ListDetail {
  id: string
  name: string
  status: string
  updatedAt: string
  store: {
    id: string
    name: string
    /** Owning household, carried so queued commands can be purged on revocation. */
    householdId: string
    sections: ListDetailSection[]
  }
  items: ListDetailListItem[]
}

export function useStoreLists(storeId: string) {
  return useQuery({
    queryKey: queryKeys.lists(storeId),
    queryFn: () => api.get<List[]>(`/lists/store/${storeId}`),
  })
}

/**
 * Server list detail projected through the pending command outbox so offline
 * add/toggle/quantity/remove/edit stay visible without overwriting server
 * truth in the cache (AC-002, AC-004, EC-004).
 *
 * Once the owning store is known, the store catalog is also subscribed to so
 * opening a list online persists `queryKeys.items(storeId)` for offline
 * autocomplete and offline add/catalog lookups (AC-001).
 */
export function useListDetail(listId: string) {
  const { commands } = useOutboxCommands()
  const query = useQuery({
    queryKey: queryKeys.list(listId),
    queryFn: () => api.get<ListDetail>(`/lists/${listId}`),
  })

  // Subscribing (not just prefetching) keeps the catalog warm on SSE-driven
  // refetches and persists it through the account query cache.
  useStoreCatalog(query.data?.store.id)

  const data = useMemo(
    () => applyOutboxOverlay(query.data, commands),
    [query.data, commands],
  )

  return { ...query, data }
}
