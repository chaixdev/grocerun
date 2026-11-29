import { useMutation, useQueryClient } from "@tanstack/react-query"
import { queryKeys } from "@/core/query"
import { useEnqueueCommand } from "@/core/outbox"
import type { ListDetail } from "./useListQueries"
import { toast } from "sonner"

// ----- Mutations (offline outbox, AC-002) -----

interface UpdateItemInput {
  itemId: string
  name: string
  sectionId?: string
  defaultUnit?: string
  note?: string
  /** Owning list so an edit can be drained for that list and overlaid. */
  listId: string
}

export function useUpdateItem() {
  const enqueue = useEnqueueCommand()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateItemInput) => {
      const detail = queryClient.getQueryData<ListDetail>(queryKeys.list(input.listId))
      return enqueue({
        type: 'UPDATE_ITEM',
        listId: input.listId,
        householdId: detail?.store.householdId,
        payload: {
          itemId: input.itemId,
          name: input.name,
          sectionId: input.sectionId ?? null,
          defaultUnit: input.defaultUnit ?? null,
          note: input.note ?? null,
          listId: input.listId,
        },
      })
    },
    onSuccess: () => toast.success("Item updated"),
    onError: () => toast.error("Failed to update item"),
  })
}
