import { useCallback, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { queryKeys } from "@/core/query"
import { useEnqueueCommand } from "@/core/outbox"
import type { ListDetail, ListDetailListItem } from "./useListQueries"

type AddItemResult =
  | { status: "ADDED"; listItem: ListDetailListItem }
  | { status: "ALREADY_EXISTS" }
  | { status: "NEEDS_SECTION" }
  | { status: "ERROR"; error: string }

type Callbacks<TData> = {
  onSuccess?: (data: TData) => void | Promise<void>
  onError?: (error: unknown) => void | Promise<void>
}

interface AddItemInput {
  listId: string
  name: string
  sectionId?: string | null
  quantity?: number
  unit?: string
}

type AddItemConfig = {
  onSuccess?: (result: AddItemResult) => void | Promise<void>
  onError?: (error: unknown) => void | Promise<void>
}

type CachedCatalogItem = {
  id: string
  name: string
  sectionId: string | null
  defaultUnit: string | null
  note?: string | null
  purchaseCount?: number
}

function newLocalId() {
  return `c${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`
}

function normalized(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Offline-tolerant add-item command (AC-002, EC-001, EC-002).
 *
 * The catalog/list checks run against the persisted query cache when it is
 * available so the dialog flow ("needs a section", "already in list") still
 * works offline. The write itself is an `ADD_ITEM` outbox command carrying
 * client-generated `itemId`/`listItemId`, which the flusher remaps to canonical
 * server IDs if a concurrent add or restore wins.
 */
export function useAddItem(config?: AddItemConfig) {
  const enqueue = useEnqueueCommand()
  const queryClient = useQueryClient()
  const [isPending, setIsPending] = useState(false)
  const configRef = useRef(config)
  configRef.current = config

  const mutationFn = useCallback(async (data: AddItemInput): Promise<AddItemResult> => {
    const name = data.name.trim()
    if (!name) {
      return { status: 'ERROR', error: 'Item name is required' }
    }

    const detail = queryClient.getQueryData<ListDetail>(queryKeys.list(data.listId))
    let catalogMatch: CachedCatalogItem | undefined

    if (detail) {
      const existing = detail.items.find(
        (listItem) => normalized(listItem.item.name) === normalized(name),
      )
      if (existing) return { status: 'ALREADY_EXISTS' }

      const catalog = queryClient.getQueryData<CachedCatalogItem[]>(
        queryKeys.items(detail.store.id),
      )
      catalogMatch = catalog?.find(
        (catalogItem) => normalized(catalogItem.name) === normalized(name),
      )

      if (!catalogMatch && data.sectionId === undefined) {
        return { status: 'NEEDS_SECTION' }
      }
    }

    const itemId = catalogMatch?.id ?? newLocalId()
    const listItemId = newLocalId()
    const quantity = data.quantity ?? 1
    const unit = data.unit ?? catalogMatch?.defaultUnit ?? null

    await enqueue({
      type: 'ADD_ITEM',
      listId: data.listId,
      payload: {
        listId: data.listId,
        name,
        quantity,
        itemId,
        listItemId,
        sectionId: data.sectionId ?? catalogMatch?.sectionId ?? null,
        ...(unit ? { unit } : {}),
      },
    })

    return {
      status: 'ADDED',
      listItem: {
        id: listItemId,
        isChecked: false,
        quantity,
        unit,
        purchasedQuantity: null,
        item: {
          id: itemId,
          name,
          sectionId: data.sectionId ?? catalogMatch?.sectionId ?? null,
          defaultUnit: unit,
          note: catalogMatch?.note ?? null,
          purchaseCount: catalogMatch?.purchaseCount ?? 0,
        },
      },
    }
  }, [enqueue, queryClient])

  const mutateAsync = useCallback(
    async (data: AddItemInput, callbacks?: Callbacks<AddItemResult>) => {
      setIsPending(true)
      try {
        const result = await mutationFn(data)
        await configRef.current?.onSuccess?.(result)
        await callbacks?.onSuccess?.(result)
        return result
      } catch (error) {
        await configRef.current?.onError?.(error)
        await callbacks?.onError?.(error)
        throw error
      } finally {
        setIsPending(false)
      }
    },
    [mutationFn],
  )

  const mutate = useCallback(
    (data: AddItemInput, callbacks?: Callbacks<AddItemResult>) => {
      void mutateAsync(data, callbacks)
    },
    [mutateAsync],
  )

  return { mutate, mutateAsync, isPending }
}
