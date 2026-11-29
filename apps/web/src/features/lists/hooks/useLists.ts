import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { api } from '@/core/lib/api'
import { queryKeys, requireOnline } from '@/core/query'
import { useEnqueueCommand, useOutboxEngine } from '@/core/outbox'
import { networkAwareErrorToast } from '@/core/lib/error-toast'
import { toast } from 'sonner'
import type { ListDetail } from './useListQueries'

export { useAddItem } from './useAddItem'

/** Bounded wait for queued list edits to flush before `Complete Trip`. */
export const COMPLETE_TRIP_DRAIN_TIMEOUT_MS = 15_000

/**
 * Resolve the owning household from the cached list detail so every queued
 * command can be purged when access is revoked (AC-009, EC-006).
 */
function cachedHouseholdId(queryClient: QueryClient, listId: string): string | undefined {
  const detail = queryClient.getQueryData<ListDetail>(queryKeys.list(listId))
  return detail?.store.householdId
}

interface ServerList {
  id: string
  name: string
  storeId: string
  status: string
  updatedAt: string
  createdAt: string
}

// ----- List lifecycle mutations (online-only, EC-007) -----

export function useCreateList() {
  const queryClient = useQueryClient()
  return useMutation<ServerList, Error, { storeId: string; name?: string }>({
    mutationFn: requireOnline((data: { storeId: string; name?: string }) =>
      api.post<ServerList>('/lists', data)),
    onSuccess: (list) => {
      if (!list?.id) {
        throw new Error('Server returned invalid list response — missing id')
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists(list.storeId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to create list')
    },
  })
}

// ----- List item mutations (offline outbox, AC-002) -----

interface ToggleItemInput {
  itemId: string
  isChecked: boolean
  purchasedQuantity?: number
  listId: string
}

export function useToggleItem() {
  const enqueue = useEnqueueCommand()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ToggleItemInput) => enqueue({
      type: 'TOGGLE_ITEM',
      listId: input.listId,
      householdId: cachedHouseholdId(queryClient, input.listId),
      payload: {
        listId: input.listId,
        listItemId: input.itemId,
        isChecked: input.isChecked,
        ...(input.purchasedQuantity !== undefined
          ? { purchasedQuantity: input.purchasedQuantity }
          : {}),
      },
    }),
    onError: () => toast.error('Failed to update item'),
  })
}

interface UpdateQuantityInput {
  listItemId: string
  quantity: number
  unit?: string
  listId: string
}

export function useUpdateItemQuantity() {
  const enqueue = useEnqueueCommand()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateQuantityInput) => enqueue({
      type: 'UPDATE_QUANTITY',
      listId: input.listId,
      householdId: cachedHouseholdId(queryClient, input.listId),
      payload: {
        listId: input.listId,
        listItemId: input.listItemId,
        quantity: input.quantity,
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
      },
    }),
    onError: () => toast.error('Failed to update quantity'),
  })
}

export function useRemoveItem() {
  const enqueue = useEnqueueCommand()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { listItemId: string; listId: string }) => enqueue({
      type: 'REMOVE_ITEM',
      listId: input.listId,
      householdId: cachedHouseholdId(queryClient, input.listId),
      payload: { listId: input.listId, listItemId: input.listItemId },
    }),
    onSuccess: () => toast.success('Item removed'),
    onError: () => toast.error('Failed to remove item'),
  })
}

// ----- List lifecycle mutations (online-only, EC-007) -----

interface ListStatusInput {
  listId: string
  storeId: string
}

function invalidateListScope(
  queryClient: ReturnType<typeof useQueryClient>,
  listId: string,
  storeId: string,
) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.list(listId) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.lists(storeId) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.lists() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
}

export function useStartShopping() {
  const queryClient = useQueryClient()
  return useMutation<{ success: boolean }, Error, ListStatusInput>({
    mutationFn: requireOnline(({ listId }: ListStatusInput) =>
      api.post<{ success: boolean }>(`/lists/${listId}/start-shopping`, {})),
    onSuccess: (_data, { listId, storeId }) => {
      invalidateListScope(queryClient, listId, storeId)
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to start shopping')
    },
  })
}

export function useCancelShopping() {
  const queryClient = useQueryClient()
  return useMutation<{ success: boolean }, Error, ListStatusInput>({
    mutationFn: requireOnline(({ listId }: ListStatusInput) =>
      api.post<{ success: boolean }>(`/lists/${listId}/cancel-shopping`, {})),
    onSuccess: (_data, { listId, storeId }) => {
      invalidateListScope(queryClient, listId, storeId)
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to cancel shopping')
    },
  })
}

/**
 * Complete Trip drains every queued edit for the list first (AC-006). If the
 * device is offline or flushing does not settle within the bounded wait, the
 * completion is rejected and all queued edits remain intact.
 */
export function useCompleteList() {
  const queryClient = useQueryClient()
  const engine = useOutboxEngine()

  return useMutation<{ success: boolean }, Error, ListStatusInput>({
    mutationFn: requireOnline(async ({ listId }: ListStatusInput) => {
      const outcome = await engine.drainOutboxForList(listId, COMPLETE_TRIP_DRAIN_TIMEOUT_MS)
      if (outcome.status === 'offline') {
        throw new Error('Complete Trip requires an internet connection to sync your changes.')
      }
      if (outcome.status === 'timeout') {
        throw new Error('Could not sync your pending changes. Check your connection and try again.')
      }
      return api.post<{ success: boolean }>(`/lists/${listId}/complete`, {})
    }),
    onSuccess: (_data, { listId, storeId }) => {
      invalidateListScope(queryClient, listId, storeId)
      void queryClient.invalidateQueries({ queryKey: queryKeys.items() })
    },
    onError: (error) => {
      if (error instanceof Error && error.message.startsWith('Could not sync your pending changes')) {
        toast.error(error.message)
        return
      }
      networkAwareErrorToast(error, 'Failed to complete trip')
    },
  })
}
