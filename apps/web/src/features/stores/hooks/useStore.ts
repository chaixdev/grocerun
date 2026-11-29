import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/core/lib/api"
import { queryKeys, requireOnline } from "@/core/query"
import { networkAwareErrorToast } from "@/core/lib/error-toast"
import { useStoreCatalog } from "@/features/lists/hooks/data-access"
import { toast } from "sonner"
import { z } from "zod"

// ----- Types -----

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const StoreSchema = z.object({
  id: z.string(),
  name: z.string(),
  location: z.string().nullable(),
  imageUrl: z.string().nullable(),
  householdId: z.string(),
})

export type Store = z.infer<typeof StoreSchema>

export function useStore(storeId: string) {
  const query = useQuery({
    queryKey: queryKeys.store(storeId),
    queryFn: () => api.get<Store>(`/stores/${storeId}`),
  })

  // Visiting a store online persists its catalog for offline search/add (AC-001).
  useStoreCatalog(storeId)

  return query
}

// ----- Mutations (online-only, EC-007) -----

export function useUpdateStore(storeId: string, options?: { onSuccess?: () => void }) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline((data: { name: string; location?: string; imageUrl?: string }) =>
      api.patch<Store>(`/stores/${storeId}`, data)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.store(storeId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stores() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
      toast.success("Store updated successfully")
      options?.onSuccess?.()
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to update store")
    },
  })
}

export function useDeleteStore(storeId: string, options?: { onSuccess?: () => void }) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline(() => api.delete(`/stores/${storeId}`)),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: queryKeys.store(storeId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stores() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.sections() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.items() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
      toast.success("Store deleted")
      options?.onSuccess?.()
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to delete store")
    },
  })
}
