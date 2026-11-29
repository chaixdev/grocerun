/**
 * React binding for the offline command outbox (AC-002 pending indicator).
 *
 * The outbox itself is framework-agnostic. The hook simply mirrors the
 * persisted queue into React state and exposes the flush/enqueue/drain helpers
 * so the UI can show `"N changes pending"` and gate `Complete Trip` on a
 * successful drain.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { getAccountKey } from '@/core/auth'
import {
  createOutboxEngine,
  type DrainOutcome,
  type FlushOutcome,
  type OutboxEngine,
} from './outbox-engine'
import type { OutboxCommand, OutboxCommandInput } from './types'

export type UseOutboxCommandsResult = {
  commands: OutboxCommand[]
  pendingCount: number
  flush: () => Promise<FlushOutcome>
  enqueue: (input: OutboxCommandInput) => Promise<OutboxCommand>
  drainForList: (listId: string, timeoutMs: number) => Promise<DrainOutcome>
}

export function useOutboxCommands(engine?: OutboxEngine): UseOutboxCommandsResult {
  const resolvedEngine = useMemo(
    () => engine ?? createOutboxEngine({ accountKey: getAccountKey() ?? 'unknown' }),
    [engine],
  )
  const [commands, setCommands] = useState<OutboxCommand[]>([])

  useEffect(() => {
    let cancelled = false

    const load = () => {
      void resolvedEngine.getCommands().then((next) => {
        if (!cancelled) setCommands(next)
      })
    }

    load()
    const unsubscribe = resolvedEngine.subscribe(load)

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [resolvedEngine])

  const flush = useCallback(() => resolvedEngine.flush(), [resolvedEngine])
  const enqueue = useCallback(
    (input: OutboxCommandInput) => resolvedEngine.enqueue(input),
    [resolvedEngine],
  )
  const drainForList = useCallback(
    (listId: string, timeoutMs: number) => resolvedEngine.drainOutboxForList(listId, timeoutMs),
    [resolvedEngine],
  )

  return {
    commands,
    pendingCount: commands.length,
    flush,
    enqueue,
    drainForList,
  }
}
