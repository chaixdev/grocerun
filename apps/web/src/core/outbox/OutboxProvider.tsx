/**
 * Account-scoped outbox context (AC-002, AC-006, AC-007).
 *
 * One `OutboxEngine` per account is shared by every feature hook and the root
 * shell so the queue, toast rejection handler, query invalidation, and
 * online/visibility auto-flush all address the same instance.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  createOutboxEngine,
  type OutboxEngine,
  type OutboxRejection,
} from './outbox-engine'
import type { OutboxCommand, OutboxCommandInput } from './types'

export const OutboxContext = createContext<OutboxEngine | null>(null)

function rejectionMessage(rejection: OutboxRejection): string {
  const error = rejection.error
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? (error as { code?: unknown }).code
    : undefined

  switch (code) {
    case 'LIST_COMPLETED':
      return 'That list was completed, so the change could not be applied.'
    case 'MEMBERSHIP_REVOKED':
    case 'HOUSEHOLD_ACCESS_REVOKED':
      return 'You no longer have access to that household.'
    case 'LIST_NOT_FOUND':
    case 'LIST_ITEM_NOT_FOUND':
    case 'ITEM_NOT_FOUND':
      return 'That item or list no longer exists.'
    default:
      return error instanceof Error
        ? error.message
        : 'A queued change could not be applied.'
  }
}

export type OutboxProviderProps = {
  accountKey: string
  /** Injectable engine for tests; production builds create one per account. */
  engine?: OutboxEngine
  children: ReactNode
}

export function OutboxProvider({ accountKey, engine: injected, children }: OutboxProviderProps) {
  const queryClient = useQueryClient()

  const engine = useMemo(
    () => injected ?? createOutboxEngine({
      accountKey,
      queryClient,
      onRejected: (rejection) => toast.error(
        <span data-testid="outbox-rejection-toast">{rejectionMessage(rejection)}</span>,
      ),
    }),
    [injected, accountKey, queryClient],
  )

  useEffect(() => {
    const flushWhenOnline = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      void engine.flush()
    }
    const flushWhenVisible = () => {
      if (document.visibilityState === 'visible') flushWhenOnline()
    }

    window.addEventListener('online', flushWhenOnline)
    document.addEventListener('visibilitychange', flushWhenVisible)
    flushWhenOnline()

    return () => {
      window.removeEventListener('online', flushWhenOnline)
      document.removeEventListener('visibilitychange', flushWhenVisible)
      engine.stop()
    }
  }, [engine])

  return <OutboxContext.Provider value={engine}>{children}</OutboxContext.Provider>
}

export function useOutboxEngine(): OutboxEngine {
  const engine = useContext(OutboxContext)
  if (!engine) {
    throw new Error('useOutboxEngine() must be used within an OutboxProvider')
  }
  return engine
}

/**
 * Enqueue an offline-tolerant command and kick the flusher immediately when
 * online so queued edits do not wait for the next network/visibility event.
 */
export function useEnqueueCommand(): (input: OutboxCommandInput) => Promise<OutboxCommand> {
  const engine = useOutboxEngine()
  return useCallback(
    async (input: OutboxCommandInput) => {
      const command = await engine.enqueue(input)
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void engine.flush()
      }
      return command
    },
    [engine],
  )
}
