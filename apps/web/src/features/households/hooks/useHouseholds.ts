import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/core/lib/api"
import { purgeHouseholdQueries, queryKeys, requireOnline } from "@/core/query"
import { networkAwareErrorToast } from "@/core/lib/error-toast"
import { useOutboxEngine } from "@/core/outbox"
import { toast } from "sonner"

// ----- Types -----

export interface Household {
  id: string
  name: string
  createdAt: string
}

type HouseholdResponse = {
  id: string
  name: string
  createdAt: string
}

// ----- Queries -----

export function useHouseholds() {
  return useQuery({
    queryKey: queryKeys.households(),
    queryFn: () => api.get<HouseholdResponse[]>('/households'),
    select: (households): Household[] => households.map((household) => ({
      id: household.id,
      name: household.name,
      createdAt: household.createdAt,
    })),
  })
}

function invalidateHouseholdLists(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.households() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.stores() })
  void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
}

// ----- Mutations (online-only, EC-007) -----

export function useCreateDefaultHousehold() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline(() => api.post("/households", { name: "My Household" })),
    onSuccess: () => {
      invalidateHouseholdLists(queryClient)
      toast.success("Household created")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to create household")
    },
  })
}

export function useCreateHousehold() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline((data: { name: string }) => api.post("/households", data)),
    onSuccess: () => {
      invalidateHouseholdLists(queryClient)
      toast.success("Household created")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to create household")
    },
  })
}

export function useRenameHousehold() {
  const queryClient = useQueryClient()
  return useMutation<unknown, Error, { householdId: string; name: string }>({
    mutationFn: requireOnline(({ householdId, name }: { householdId: string; name: string }) =>
      api.patch(`/households/${householdId}`, { name })),
    onSuccess: (_data, { householdId }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.household(householdId) })
      invalidateHouseholdLists(queryClient)
      toast.success("Household updated")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to rename household")
    },
  })
}

export function useDeleteHousehold() {
  const queryClient = useQueryClient()
  const engine = useOutboxEngine()
  return useMutation<unknown, Error, string>({
    mutationFn: requireOnline((id: string) => api.delete(`/households/${id}`)),
    onSuccess: async (_data, id) => {
      purgeHouseholdQueries(queryClient, id)
      await engine.purgeHouseholdFromOutbox(id)
      invalidateHouseholdLists(queryClient)
      toast.success("Household deleted")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to delete household")
    },
  })
}

export function useRemoveMember() {
  const queryClient = useQueryClient()
  return useMutation<unknown, Error, { householdId: string; memberUserId: string }>({
    mutationFn: requireOnline(({ householdId, memberUserId }: {
      householdId: string
      memberUserId: string
    }) => api.delete(`/households/${householdId}/members/${memberUserId}`)),
    onSuccess: (_data, { householdId }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.household(householdId) })
      invalidateHouseholdLists(queryClient)
      toast.success("Member removed")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to remove member")
    },
  })
}
