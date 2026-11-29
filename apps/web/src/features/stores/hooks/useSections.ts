/**
 * useSections — TanStack Query reads, online-only REST mutations.
 *
 *   - useSections(storeId)        → { data: Section[], isLoading: boolean }
 *   - useCreateSection(storeId)   → mutation
 *   - useUpdateSection(storeId)   → mutation
 *   - useDeleteSection(storeId)   → mutation
 *   - useReorderSections(storeId) → mutation
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/core/lib/api"
import { queryKeys, requireOnline } from "@/core/query"
import { networkAwareErrorToast } from "@/core/lib/error-toast"
import { toast } from "sonner"

// ----- Types -----

export interface Section {
  id: string
  name: string
  order: number
}

// ---------------------------------------------------------------------------
// useSections — persisted TanStack Query read
// ---------------------------------------------------------------------------

export function useSections(storeId: string): { data: Section[]; isLoading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.sections(storeId),
    queryFn: () => api.get<Section[]>(`/sections/store/${storeId}`),
  })

  return { data: data ?? [], isLoading }
}

// ---------------------------------------------------------------------------
// Mutation hooks — REST API (online-only, EC-007)
// ---------------------------------------------------------------------------

export function useCreateSection(storeId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline((data: { name: string; order?: number }) =>
      api.post<Section>('/sections', { ...data, storeId })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sections(storeId) })
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to create section')
    },
  })
}

export function useUpdateSection(storeId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline(({ id, name }: { id: string; name: string }) =>
      api.patch(`/sections/${id}`, { name })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sections(storeId) })
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to update section')
    },
  })
}

export function useDeleteSection(storeId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline((id: string) => api.delete(`/sections/${id}`)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sections(storeId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.items() })
      toast.success('Section deleted')
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to delete section')
    },
  })
}

export function useReorderSections(storeId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: requireOnline((orderedIds: string[]) =>
      api.post(`/sections/store/${storeId}/reorder`, { orderedIds })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sections(storeId) })
    },
    onError: (error) => {
      networkAwareErrorToast(error, 'Failed to save order')
    },
  })
}
