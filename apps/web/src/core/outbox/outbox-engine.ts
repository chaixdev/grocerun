/**
 * Sequential FIFO outbox flusher (AC-002, AC-006, AC-007, EC-001–EC-003,
 * EC-006).
 *
 * - Replays one command at a time in insertion order, sending the command ID as
 *   `Idempotency-Key`.
 * - On a successful `ADD_ITEM`, atomically remaps any remaining commands that
 *   referenced the client-generated IDs to the canonical server IDs.
 * - `5xx` / network / `401` failures keep the command at the head and retry
 *   with exponential backoff; `400` / `403` / `404` (and other non-retryable
 *   `4xx`) drop the command, notify the caller for a toast, and invalidate the
 *   affected queries so the UI reconciles to server truth.
 * - `drainOutboxForList()` flushes before `Complete Trip` and fails cleanly
 *   (offline / timeout) while leaving every queued edit intact.
 * - A multi-tab lock prevents two tabs from flushing the same command.
 */

import type { QueryClient } from '@tanstack/react-query'
import { purgeHouseholdQueries, queryKeys } from '@/core/query/query-keys'
import { createOutboxLock, type OutboxLockRunner } from './lock'
import { OutboxStore, createIdbOutboxStorage, type OutboxStoreOptions } from './store'
import { defaultOutboxTransport } from './transport'
import {
  commandListId,
  type AddItemCommand,
  type OutboxCommand,
  type OutboxCommandInput,
  type OutboxRequest,
  type OutboxTransport,
  OutboxRequestError,
} from './types'

export const DEFAULT_BASE_BACKOFF_MS = 1_000
export const DEFAULT_MAX_BACKOFF_MS = 30_000

export type OutboxRejection = {
  command: OutboxCommand
  error: unknown
  reason: 'permanent'
}

export type FlushOutcome =
  | { status: 'drained'; processed: number; remaining: 0 }
  | { status: 'retry'; processed: number; remaining: number; attempts: number; error: unknown }
  | { status: 'busy'; processed: number; remaining: number }
  | { status: 'offline'; processed: number; remaining: number }

export type DrainOutcome =
  | { status: 'drained'; remaining: 0 }
  | { status: 'offline'; remaining: number }
  | { status: 'timeout'; remaining: number }

export type OutboxEngineOptions = {
  accountKey: string
  store?: OutboxStore
  transport?: OutboxTransport
  lock?: OutboxLockRunner
  queryClient?: QueryClient
  isOnline?: () => boolean
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** setTimeout-compatible scheduler (injectable for deterministic tests). */
  setTimeoutFn?: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void
  baseBackoffMs?: number
  maxBackoffMs?: number
  /** Automatically schedule a backoff retry after a transient failure. */
  autoScheduleRetry?: boolean
  onRejected?: (rejection: OutboxRejection) => void
  onFlushed?: (command: OutboxCommand) => void
  storeOptions?: OutboxStoreOptions
}

export type OutboxEngine = {
  enqueue: (input: OutboxCommandInput) => Promise<OutboxCommand>
  getCommands: () => Promise<OutboxCommand[]>
  getPendingCount: () => Promise<number>
  subscribe: (listener: () => void) => () => void
  flush: () => Promise<FlushOutcome>
  drainOutboxForList: (listId: string, timeoutMs: number) => Promise<DrainOutcome>
  purgeHouseholdFromOutbox: (householdId: string) => Promise<number>
  /** Drop every queued command and cancel any scheduled retry (logout / reset). */
  clear: () => Promise<void>
  /** Cancel any scheduled backoff retry. */
  stop: () => void
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function createTransportRequest(command: OutboxCommand): OutboxRequest {
  const headers = { 'Idempotency-Key': command.id }

  switch (command.type) {
    case 'ADD_ITEM': {
      const payload = command.payload
      return {
        method: 'POST',
        path: '/lists/items/add',
        headers,
        body: {
          listId: payload.listId,
          name: payload.name,
          quantity: payload.quantity,
          ...(payload.sectionId !== undefined ? { sectionId: payload.sectionId } : {}),
          ...(payload.unit !== undefined ? { unit: payload.unit } : {}),
          itemId: payload.itemId,
          listItemId: payload.listItemId,
          // Concurrent offline adds converge on one canonical row (EC-002).
          idempotentMerge: true,
        },
      }
    }
    case 'TOGGLE_ITEM': {
      const payload = command.payload
      return {
        method: 'PATCH',
        path: '/lists/items/toggle',
        headers,
        body: {
          listItemId: payload.listItemId,
          isChecked: payload.isChecked,
          ...(payload.purchasedQuantity !== undefined
            ? { purchasedQuantity: payload.purchasedQuantity }
            : {}),
        },
      }
    }
    case 'UPDATE_QUANTITY': {
      const payload = command.payload
      return {
        method: 'PATCH',
        path: '/lists/items/quantity',
        headers,
        body: {
          listItemId: payload.listItemId,
          quantity: payload.quantity,
          ...(payload.unit !== undefined ? { unit: payload.unit } : {}),
        },
      }
    }
    case 'REMOVE_ITEM':
      return {
        method: 'DELETE',
        path: `/lists/items/${encodeURIComponent(command.payload.listItemId)}`,
        headers,
      }
    case 'UPDATE_ITEM': {
      const payload = command.payload
      return {
        method: 'PATCH',
        path: `/items/${encodeURIComponent(payload.itemId)}`,
        headers,
        body: {
          itemId: payload.itemId,
          name: payload.name,
          ...(payload.sectionId !== undefined ? { sectionId: payload.sectionId } : {}),
          ...(payload.defaultUnit !== undefined ? { defaultUnit: payload.defaultUnit } : {}),
          ...(payload.note !== undefined ? { note: payload.note } : {}),
        },
      }
    }
  }
}

function statusOf(error: unknown): number | undefined {
  if (error instanceof OutboxRequestError) return error.status
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status?: unknown }).status
    if (typeof status === 'number') return status
  }
  return undefined
}

function codeOf(error: unknown): string | undefined {
  if (error instanceof OutboxRequestError && error.code) return error.code
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string') return code
  }
  return undefined
}

/**
 * Losing household access invalidates every queued edit for that household:
 * replaying them one-by-one would only repeat the same 403 toast (AC-009).
 */
function isRevocationCode(code: string | undefined): boolean {
  return code === 'HOUSEHOLD_ACCESS_REVOKED' || code === 'MEMBERSHIP_REVOKED'
}

/**
 * `5xx`, `401`, `408`, `429`, and network failures keep the command queued.
 * Any other `4xx` is a permanent rejection.
 */
function isTransient(error: unknown): boolean {
  const status = statusOf(error)
  if (status === undefined) return true
  if (status === 401 || status === 408 || status === 429) return true
  if (status >= 500) return true
  return status < 400
}

function retryDelay(attempts: number, baseMs: number, maxMs: number): number {
  const exponent = Math.max(0, attempts - 1)
  return Math.min(baseMs * 2 ** exponent, maxMs)
}

function extractCanonicalIds(
  result: unknown,
): { listItemId?: string; itemId?: string } {
  if (typeof result !== 'object' || result === null) return {}
  const record = result as Record<string, unknown>

  const listItemId = typeof record.id === 'string'
    ? record.id
    : (typeof record.listItemId === 'string' ? record.listItemId : undefined)

  let itemId = typeof record.itemId === 'string' ? record.itemId : undefined
  const item = record.item
  if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') {
    itemId = item.id
  }

  return { listItemId, itemId }
}

function buildRemap(
  command: AddItemCommand,
  result: unknown,
): { listItemIds?: Map<string, string>; itemIds?: Map<string, string> } | undefined {
  const canonical = extractCanonicalIds(result)
  const listItemIds = new Map<string, string>()
  const itemIds = new Map<string, string>()

  if (canonical.listItemId && canonical.listItemId !== command.payload.listItemId) {
    listItemIds.set(command.payload.listItemId, canonical.listItemId)
  }
  if (canonical.itemId && canonical.itemId !== command.payload.itemId) {
    itemIds.set(command.payload.itemId, canonical.itemId)
  }

  if (listItemIds.size === 0 && itemIds.size === 0) return undefined
  return {
    ...(listItemIds.size > 0 ? { listItemIds } : {}),
    ...(itemIds.size > 0 ? { itemIds } : {}),
  }
}

function invalidateForCommand(queryClient: QueryClient | undefined, command: OutboxCommand): void {
  if (!queryClient) return
  const listId = commandListId(command)

  if (listId) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.list(listId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.lists() })
  }

  if (command.type === 'UPDATE_ITEM') {
    void queryClient.invalidateQueries({ queryKey: queryKeys.items() })
    void queryClient.invalidateQueries({ queryKey: queryKeys.sections() })
  }
}

export function createOutboxEngine(options: OutboxEngineOptions): OutboxEngine {
  const store = options.store ?? new OutboxStore({
    storage: createIdbOutboxStorage(options.accountKey),
    ...options.storeOptions,
  })
  const transport = options.transport ?? defaultOutboxTransport
  const lock = options.lock ?? createOutboxLock(options.accountKey)
  const queryClient = options.queryClient
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? defaultSleep
  const setTimeoutFn = options.setTimeoutFn
    ?? ((handler: () => void, ms: number) => setTimeout(handler, ms))
  const clearTimeoutFn = options.clearTimeoutFn
    ?? ((handle: ReturnType<typeof setTimeout>) => clearTimeout(handle))
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
  const autoScheduleRetry = options.autoScheduleRetry ?? true
  const isOnline = options.isOnline
    ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false)

  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let activeFlush: Promise<FlushOutcome> | null = null

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeoutFn(retryTimer)
      retryTimer = null
    }
  }

  function scheduleRetry(delayMs: number): void {
    if (!autoScheduleRetry) return
    clearRetryTimer()
    retryTimer = setTimeoutFn(() => {
      retryTimer = null
      void flush()
    }, delayMs)
  }

  async function countForList(listId: string): Promise<number> {
    const commands = await store.read()
    return commands.filter((command) => commandListId(command) === listId).length
  }

  /**
   * After a revocation rejection, drop every remaining command scoped to the
   * same household (falling back to the same list for legacy commands that
   * predate `householdId`) and scrub the household's cached queries so a single
   * notification is followed by an immediate UI reset (AC-009).
   */
  async function purgeRevokedScope(command: OutboxCommand): Promise<void> {
    const householdId = command.householdId
    const listId = commandListId(command)

    await store.removeWhere((queued) => {
      if (householdId && queued.householdId === householdId) return true
      return listId !== undefined && commandListId(queued) === listId
    })

    if (householdId && queryClient) {
      purgeHouseholdQueries(queryClient, householdId)
      return
    }

    if (queryClient) {
      if (listId) queryClient.removeQueries({ queryKey: queryKeys.list(listId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists() })
    }
  }

  async function runFlush(shouldScheduleRetry: boolean): Promise<FlushOutcome> {
    if (!isOnline()) {
      return {
        status: 'offline',
        processed: 0,
        remaining: await store.getPendingCount(),
      }
    }

    const locked = await lock.runExclusive(async (): Promise<FlushOutcome> => {
      let processed = 0

      for (;;) {
        const commands = await store.read()
        const command = commands[0]
        if (!command) {
          clearRetryTimer()
          return { status: 'drained', processed, remaining: 0 }
        }

        let response: unknown
        try {
          response = await transport(createTransportRequest(command))
        } catch (error) {
          if (isTransient(error)) {
            const attempts = await store.recordAttempt(command.id)
            const remaining = await store.getPendingCount()
            if (shouldScheduleRetry) {
              scheduleRetry(retryDelay(attempts, baseBackoffMs, maxBackoffMs))
            }
            return { status: 'retry', processed, remaining, attempts, error }
          }

          // Permanent rejection: drop without blocking unrelated commands.
          if (isRevocationCode(codeOf(error))) {
            // A revoked household invalidates every queued edit for it, so
            // purge once instead of replaying each command into the same 403.
            await purgeRevokedScope(command)
          } else {
            await store.removeCommand(command.id)
          }
          options.onRejected?.({ command, error, reason: 'permanent' })
          invalidateForCommand(queryClient, command)
          continue
        }

        const remap = command.type === 'ADD_ITEM' ? buildRemap(command, response) : undefined
        await store.completeCommand(command.id, remap)
        // Once the command leaves the queue its overlay projection stops
        // applying, so the cached server read must be refreshed or the UI would
        // snap back to the pre-edit value until the next stale/focus refetch.
        // A refetch here cannot flicker: any still-queued commands for the list
        // keep projecting on top of the fresh server data (EC-004).
        invalidateForCommand(queryClient, command)
        options.onFlushed?.(command)
        processed += 1
      }
    })

    if (!locked.acquired) {
      return {
        status: 'busy',
        processed: 0,
        remaining: await store.getPendingCount(),
      }
    }

    return locked.value
  }

  function flush(): Promise<FlushOutcome> {
    if (activeFlush) return activeFlush

    activeFlush = (async () => {
      try {
        return await runFlush(true)
      } finally {
        activeFlush = null
      }
    })()

    return activeFlush
  }

  async function drainOutboxForList(listId: string, timeoutMs: number): Promise<DrainOutcome> {
    let remaining = await countForList(listId)
    if (remaining === 0) return { status: 'drained', remaining: 0 }
    if (!isOnline()) return { status: 'offline', remaining }

    const deadline = now() + timeoutMs

    for (;;) {
      remaining = await countForList(listId)
      if (remaining === 0) return { status: 'drained', remaining: 0 }

      const timeLeft = deadline - now()
      if (timeLeft <= 0) return { status: 'timeout', remaining }

      const outcome = await runFlush(false)

      if (outcome.status === 'offline') {
        return { status: 'offline', remaining: await countForList(listId) }
      }

      if (outcome.status === 'busy' || outcome.status === 'retry') {
        const backoff = outcome.status === 'retry'
          ? retryDelay(outcome.attempts, baseBackoffMs, maxBackoffMs)
          : 50
        const wait = Math.min(backoff, Math.max(0, deadline - now()))
        await sleep(wait > 0 ? wait : 1)
        continue
      }
      // `drained` — loop re-checks that no new command appeared for the list.
    }
  }

  async function purgeHouseholdFromOutbox(householdId: string): Promise<number> {
    return store.removeWhere((command) => command.householdId === householdId)
  }

  async function clear(): Promise<void> {
    clearRetryTimer()
    await store.clear()
  }

  return {
    enqueue: (input) => store.enqueue(input),
    getCommands: () => store.read(),
    getPendingCount: () => store.getPendingCount(),
    subscribe: (listener) => store.subscribe(listener),
    flush,
    drainOutboxForList,
    purgeHouseholdFromOutbox,
    clear,
    stop: () => {
      clearRetryTimer()
    },
  }
}
