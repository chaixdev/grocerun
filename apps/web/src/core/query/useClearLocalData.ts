/**
 * Clear local cache, outbox, and legacy databases for the current account,
 * then refetch active queries from the server.
 */

import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getAccountKey } from '@/core/auth'
import { useOutboxEngine } from '@/core/outbox'
import { clearAllLocalData } from './legacy-cleanup'
import { queryKeys } from './query-keys'

export function useClearLocalData(): () => Promise<void> {
  const queryClient = useQueryClient()
  const engine = useOutboxEngine()

  return useCallback(async () => {
    // Clear through the engine first so subscribers observe the empty queue and
    // the "N changes pending" pill resets immediately (AC-007).
    await engine.clear()
    await clearAllLocalData(getAccountKey(), { queryClient })
    await queryClient.invalidateQueries({ queryKey: queryKeys.all })
    await queryClient.refetchQueries({ queryKey: queryKeys.all, type: 'active' })
  }, [engine, queryClient])
}
