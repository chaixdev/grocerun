/**
 * TanStack Query client defaults for the single-authority REST cache.
 *
 * - `offlineFirst` lets reads resolve from cache when the network is absent.
 * - `gcTime: 7d` keeps previously visited lists readable across typical
 *   offline sessions; anything older is dropped and refetched on reconnect.
 * - `staleTime: 30s` avoids refetch storms while still converging quickly.
 * - Mutations are never persisted/dehydrated — Slice 3's outbox is the single
 *   durable write queue.
 */

import { QueryClient } from '@tanstack/react-query'

export const QUERY_STALE_TIME_MS = 30_000
export const QUERY_GC_TIME_MS = 7 * 24 * 60 * 60 * 1000
export const QUERY_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'offlineFirst',
        staleTime: QUERY_STALE_TIME_MS,
        gcTime: QUERY_GC_TIME_MS,
      },
      mutations: {
        networkMode: 'offlineFirst',
        retry: false,
      },
    },
  })
}

/** Mutations are owned by the persisted outbox, never the query cache. */
export function shouldDehydrateMutation(): boolean {
  return false
}
