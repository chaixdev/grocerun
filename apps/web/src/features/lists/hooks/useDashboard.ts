import { useQuery } from "@tanstack/react-query"
import { api } from "@/core/lib/api"
import { queryKeys } from "@/core/query"

// ----- Types -----

export interface DashboardList {
  id: string
  name: string
  status: string
  updatedAt: string
  _count: { items: number }
}

export interface DashboardStore {
  id: string
  name: string
  location: string | null
  lists: DashboardList[]
}

export interface DashboardHousehold {
  id: string
  name: string
  stores: DashboardStore[]
}

interface HouseholdOverview {
  id: string
  name: string
  stores: Array<{
    id: string
    name: string
    location: string | null
    lists: DashboardList[]
  }>
}

export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.householdOverview(),
    queryFn: () => api.get<HouseholdOverview[]>('/household-overview'),
    select: (households): DashboardHousehold[] => households
      .map((household) => ({
        id: household.id,
        name: household.name,
        stores: household.stores
          .map((store) => ({
            id: store.id,
            name: store.name,
            location: store.location ?? null,
            lists: [...store.lists]
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
              .map((list) => ({
                id: list.id,
                name: list.name,
                status: list.status,
                updatedAt: list.updatedAt,
                _count: { items: list._count?.items ?? 0 },
              })),
          }))
          .filter((store) => store.lists.length > 0),
      }))
      .filter((household) => household.stores.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name)),
  })
}
