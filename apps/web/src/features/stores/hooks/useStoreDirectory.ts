import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/core/lib/api"
import { queryKeys, requireOnline } from "@/core/query"
import { networkAwareErrorToast } from "@/core/lib/error-toast"
import { toast } from "sonner"

// ----- Types -----

export interface DirectoryStore {
  id: string
  name: string
  location: string | null
  activeListId: string | null
}

export interface DirectoryHousehold {
  id: string
  name: string
  stores: DirectoryStore[]
}

interface HouseholdOverview {
  id: string
  name: string
  stores: Array<{
    id: string
    name: string
    location: string | null
    lists: Array<{ id: string; status: string; updatedAt: string }>
  }>
}

export function useStoreDirectory() {
  return useQuery({
    queryKey: queryKeys.householdOverview(),
    queryFn: () => api.get<HouseholdOverview[]>('/household-overview'),
    select: (households): DirectoryHousehold[] => households
      .map((household) => ({
        id: household.id,
        name: household.name,
        stores: household.stores
          .map((store) => {
            const activeList = [...store.lists]
              .filter((list) => list.status !== 'COMPLETED')
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
            return {
              id: store.id,
              name: store.name,
              location: store.location ?? null,
              activeListId: activeList?.id ?? null,
            }
          }),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  })
}

// ----- Mutations (online-only, EC-007) -----

export function useCreateStore() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline((data: { name: string; householdId: string; location?: string }) =>
      api.post("/stores", data)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.stores() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
      toast.success("Store created")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to create store")
    },
  })
}
