/**
 * React binding for the offline command outbox (AC-002 pending indicator).
 *
 * The outbox itself is framework-agnostic. The hook mirrors the shared
 * account-scoped engine's persisted queue into React state and exposes the
 * flush/enqueue/drain helpers so the UI can show `"N changes pending"` and gate
 * `Complete Trip` on a successful drain.
 */

import { useCallback, useContext, useEffect, useState } from 'react'
import { OutboxContext } from './OutboxProvider'
import type { DrainOutcome, FlushOutcome, OutboxEngine } from './outbox-engine'
import type { OutboxCommand, OutboxCommandInput } from './types'

export type UseOutboxCommandsResult = {
  commands: OutboxCommand[]
  pendingCount: number
  flush: () => Promise<FlushOutcome>
  enqueue: (input: OutboxCommandInput) => Promise<OutboxCommand>
  drainForList: (listId: string, timeoutMs: number) => Promise<DrainOutcome>
}

export function useOutboxCommands(engineOverride?: OutboxEngine): UseOutboxCommandsResult {
  const contextEngine = useContext(OutboxContext)
  const engine = engineOverride ?? contextEngine

  if (!engine) {
    throw new Error('useOutboxCommands() must be used within an OutboxProvider')
  }

  const [commands, setCommands] = useState<OutboxCommand[]>([])

  useEffect(() => {
    let cancelled = false

    const load = () => {
      void engine.getCommands().then((next) => {
        if (!cancelled) setCommands(next)
      })
    }

    load()
    const unsubscribe = engine.subscribe(load)

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [engine])

  const flush = useCallback(() => engine.flush(), [engine])
  const enqueue = useCallback(
    (input: OutboxCommandInput) => engine.enqueue(input),
    [engine],
  )
  const drainForList = useCallback(
    (listId: string, timeoutMs: number) => engine.drainOutboxForList(listId, timeoutMs),
    [engine],
  )

  return {
    commands,
    pendingCount: commands.length,
    flush,
    enqueue,
    drainForList,
  }
}
