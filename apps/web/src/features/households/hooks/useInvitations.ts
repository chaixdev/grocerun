import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError } from "@/core/lib/api"
import {
  purgeHouseholdQueries,
  queryKeys,
  requireOnline,
} from "@/core/query"
import { networkAwareErrorToast } from "@/core/lib/error-toast"
import { useOutboxEngine } from "@/core/outbox"
import { toast } from "sonner"
import { router } from "@/router"

// ----- Types -----

export interface InvitationData {
  token: string
  expiresAt: string
}

export interface InvitationDetails {
  householdName: string
  ownerName: string
  creatorName: string
}

export interface HouseholdMemberSummary {
  userId: string
  name: string
  image: string
}

export interface SettingsHousehold {
  id: string
  name: string
  ownerId: string | null
  _count: { users: number }
  members: HouseholdMemberSummary[]
}

type HouseholdViewResponse = {
  id: string
  name: string
  ownerId: string | null
  _count: { users: number }
  members: HouseholdMemberSummary[]
}

// ----- Settings Households -----

export function useSettingsHouseholds() {
  return useQuery({
    queryKey: queryKeys.households(),
    queryFn: () => api.get<HouseholdViewResponse[]>('/households'),
    select: (households): SettingsHousehold[] => households.map((household) => ({
      id: household.id,
      name: household.name,
      ownerId: household.ownerId ?? null,
      _count: { users: household._count?.users ?? household.members.length },
      members: household.members ?? [],
    })),
  })
}

// ----- Invitation Mutations (online-only, EC-007) -----

export function useCreateInvitation() {
  const queryClient = useQueryClient()
  return useMutation<InvitationData, Error, { householdId: string }>({
    mutationFn: requireOnline((data: { householdId: string }) =>
      api.post<InvitationData>("/invitations", data)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.households() })
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to create invitation")
    },
  })
}

export function useGetInvitationDetails() {
  return useMutation<InvitationDetails, Error, string>({
    mutationFn: requireOnline((token: string) =>
      api.get<InvitationDetails>(`/invitations/${token}/details`)),
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to verify invitation")
    },
  })
}

export function useJoinHousehold() {
  const queryClient = useQueryClient()
  return useMutation<{ householdName: string }, Error, string>({
    mutationFn: requireOnline((token: string) =>
      api.post<{ householdName: string }>("/invitations/join", { token })),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.all })
      toast.success("Joined Household", {
        description: `You have successfully joined ${data.householdName}`,
      })
      router.navigate({ to: "/lists", replace: true })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 400 && String(error.message).includes('already a member')) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.all })
        toast.success("Household already linked", {
          description: "Refreshing your local data.",
        })
        router.navigate({ to: "/lists", replace: true })
        return
      }
      networkAwareErrorToast(error, "Failed to join household")
    },
  })
}

export function useLeaveHousehold() {
  const queryClient = useQueryClient()
  const engine = useOutboxEngine()
  return useMutation<unknown, Error, string>({
    mutationFn: requireOnline((id: string) => api.post(`/households/${id}/leave`, {})),
    onSuccess: async (_data, householdId) => {
      purgeHouseholdQueries(queryClient, householdId)
      await engine.purgeHouseholdFromOutbox(householdId)
      void queryClient.invalidateQueries({ queryKey: queryKeys.households() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.householdOverview() })
      toast.success("Left household")
    },
    onError: (error) => {
      networkAwareErrorToast(error, "Failed to leave household")
    },
  })
}
