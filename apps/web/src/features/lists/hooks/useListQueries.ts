import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/core/lib/api'
import { queryKeys } from '@/core/query'
import { applyOutboxOverlay, useOutboxCommands } from '@/core/outbox'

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
 */
export function useListDetail(listId: string) {
  const { commands } = useOutboxCommands()
  const query = useQuery({
    queryKey: queryKeys.list(listId),
    queryFn: () => api.get<ListDetail>(`/lists/${listId}`),
  })

  const data = useMemo(
    () => applyOutboxOverlay(query.data, commands),
    [query.data, commands],
  )

  return { ...query, data }
}
