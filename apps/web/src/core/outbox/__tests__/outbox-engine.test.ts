import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/core/query/query-client'
import { queryKeys } from '@/core/query/query-keys'
import {
  createOutboxEngine,
  DEFAULT_BASE_BACKOFF_MS,
  type OutboxEngine,
  type OutboxEngineOptions,
  type OutboxRejection,
} from '../outbox-engine'
import type { OutboxLockRunner } from '../lock'
import { OutboxStore } from '../store'
import {
  OutboxRequestError,
  type OutboxCommand,
  type OutboxRequest,
  type OutboxTransport,
} from '../types'
import {
  addItemInput,
  createMemoryStorage,
  passthroughLock,
  sequenceIds,
  toggleInput,
} from './helpers'

function makeStore(ids?: string[]): OutboxStore {
  const { storage } = createMemoryStorage()
  return new OutboxStore({
    storage,
    ...(ids ? { idFactory: sequenceIds(...ids) } : {}),
  })
}

function makeEngine(
  store: OutboxStore,
  overrides: Partial<OutboxEngineOptions> = {},
): OutboxEngine {
  return createOutboxEngine({
    accountKey: 'user-a',
    store,
    lock: passthroughLock,
    isOnline: () => true,
    autoScheduleRetry: false,
    ...overrides,
  })
}

function requestPath(request: OutboxRequest): string {
  return `${request.method} ${request.path}`
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('FIFO outbox flusher', () => {
  it('flushes commands one at a time in FIFO order with unique Idempotency-Key headers', async () => {
    vi.useFakeTimers()
    const store = makeStore(['cmd-add', 'cmd-toggle', 'cmd-qty', 'cmd-remove', 'cmd-item'])
    const requests: OutboxRequest[] = []
    let inFlight = 0
    let maxInFlight = 0

    const transport: OutboxTransport = async (request) => {
      requests.push(request)
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 0))
      inFlight -= 1
      if (request.path === '/lists/items/add') {
        return { id: 'client-list-item-1', itemId: 'client-item-1', item: { id: 'client-item-1' } }
      }
      return { success: true }
    }

    const engine = makeEngine(store, { transport })
    const added = await engine.enqueue(addItemInput())
    await engine.enqueue(toggleInput('client-list-item-1', true))
    await engine.enqueue({
      type: 'UPDATE_QUANTITY',
      listId: 'list-1',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1', quantity: 2, unit: 'carton' },
    })
    await engine.enqueue({
      type: 'REMOVE_ITEM',
      listId: 'list-1',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1' },
    })
    await engine.enqueue({
      type: 'UPDATE_ITEM',
      listId: 'list-1',
      payload: {
        itemId: 'client-item-1',
        name: 'Oat Milk 2%',
        sectionId: 'section-1',
        defaultUnit: 'carton',
        note: 'Chilled',
        listId: 'list-1',
      },
    })

    const flushPromise = engine.flush()
    await vi.runAllTimersAsync()
    const outcome = await flushPromise

    expect(outcome).toEqual({ status: 'drained', processed: 5, remaining: 0 })
    expect(maxInFlight).toBe(1)
    expect(requests.map(requestPath)).toEqual([
      'POST /lists/items/add',
      'PATCH /lists/items/toggle',
      'PATCH /lists/items/quantity',
      'DELETE /lists/items/client-list-item-1',
      'PATCH /items/client-item-1',
    ])

    const keys = requests.map((request) => request.headers['Idempotency-Key'])
    expect(keys).toEqual(['cmd-add', 'cmd-toggle', 'cmd-qty', 'cmd-remove', 'cmd-item'])
    expect(new Set(keys).size).toBe(requests.length)
    expect(added.id).toBe('cmd-add')

    const addBody = requests[0].body as Record<string, unknown>
    expect(addBody).toMatchObject({
      listId: 'list-1',
      name: 'Oat Milk',
      itemId: 'client-item-1',
      listItemId: 'client-list-item-1',
      idempotentMerge: true,
    })
  })

  it('remaps client IDs to canonical server IDs across remaining commands (EC-001 / EC-002)', async () => {
    const store = makeStore(['cmd-add', 'cmd-toggle', 'cmd-qty', 'cmd-remove', 'cmd-item'])
    const requests: OutboxRequest[] = []
    let commandsDuringToggle: OutboxCommand[] | undefined

    const transport: OutboxTransport = async (request) => {
      requests.push(request)
      if (request.path === '/lists/items/add') {
        return { id: 'server-list-item-1', itemId: 'server-item-1', item: { id: 'server-item-1' } }
      }
      if (request.path === '/lists/items/toggle') {
        commandsDuringToggle = await store.read()
      }
      return { success: true }
    }

    const engine = makeEngine(store, { transport })
    await engine.enqueue(addItemInput())
    await engine.enqueue(toggleInput('client-list-item-1', true))
    await engine.enqueue({
      type: 'UPDATE_QUANTITY',
      listId: 'list-1',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1', quantity: 2 },
    })
    await engine.enqueue({
      type: 'REMOVE_ITEM',
      listId: 'list-1',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1' },
    })
    await engine.enqueue({
      type: 'UPDATE_ITEM',
      listId: 'list-1',
      payload: { itemId: 'client-item-1', name: 'Oat Milk 2%', listId: 'list-1' },
    })

    await expect(engine.flush()).resolves.toEqual({
      status: 'drained',
      processed: 5,
      remaining: 0,
    })

    const toggle = requests.find((request) => request.path === '/lists/items/toggle')
    expect(toggle?.body).toMatchObject({ listItemId: 'server-list-item-1' })

    const quantity = requests.find((request) => request.path === '/lists/items/quantity')
    expect(quantity?.body).toMatchObject({ listItemId: 'server-list-item-1' })

    const remove = requests.find((request) => request.path === '/lists/items/server-list-item-1')
    expect(remove?.method).toBe('DELETE')

    const itemEdit = requests.find((request) => request.path === '/items/server-item-1')
    expect(itemEdit?.body).toMatchObject({ itemId: 'server-item-1' })

    // The rewrite was persisted before the next command was sent.
    const toggleCommand = commandsDuringToggle?.find((command) => command.type === 'TOGGLE_ITEM')
    expect(toggleCommand?.type === 'TOGGLE_ITEM' ? toggleCommand.payload.listItemId : null)
      .toBe('server-list-item-1')
    const itemCommand = commandsDuringToggle?.find((command) => command.type === 'UPDATE_ITEM')
    expect(itemCommand?.type === 'UPDATE_ITEM' ? itemCommand.payload.itemId : null)
      .toBe('server-item-1')
  })

  it.each([
    ['5xx', () => new OutboxRequestError('Server error', 503)],
    ['401', () => new OutboxRequestError('Session expired', 401)],
    ['network', () => new TypeError('Failed to fetch')],
  ])('retries %s failures at the head with backoff and keeps the edit', async (_label, makeError) => {
    vi.useFakeTimers()
    const store = makeStore(['cmd-toggle'])
    let calls = 0
    const transport: OutboxTransport = async () => {
      calls += 1
      if (calls === 1) throw makeError()
      return { success: true }
    }

    const engine = makeEngine(store, { transport, autoScheduleRetry: true })
    await engine.enqueue(toggleInput('li-1', true))

    await expect(engine.flush()).resolves.toMatchObject({
      status: 'retry',
      attempts: 1,
      remaining: 1,
    })
    expect(await engine.getPendingCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(DEFAULT_BASE_BACKOFF_MS)
    await engine.flush()

    expect(calls).toBe(2)
    expect(await engine.getPendingCount()).toBe(0)
    engine.stop()
  })

  it.each([400, 403, 404])('drops permanent %s rejections without blocking later commands', async (status) => {
    const store = makeStore()
    const queryClient = createAppQueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const onRejected = vi.fn((_rejection: OutboxRejection) => {})
    let calls = 0

    const transport: OutboxTransport = async () => {
      calls += 1
      if (calls === 1) throw new OutboxRequestError('Rejected', status, 'LIST_COMPLETED')
      return { success: true }
    }

    const engine = makeEngine(store, { transport, queryClient, onRejected })
    const rejected = await engine.enqueue(toggleInput('li-1', true))
    await engine.enqueue({
      type: 'UPDATE_QUANTITY',
      listId: 'list-1',
      payload: { listId: 'list-1', listItemId: 'li-1', quantity: 2 },
    })

    await expect(engine.flush()).resolves.toMatchObject({ status: 'drained' })
    expect(calls).toBe(2)
    expect(await engine.getPendingCount()).toBe(0)

    expect(onRejected).toHaveBeenCalledTimes(1)
    const rejection = onRejected.mock.calls[0][0]
    expect(rejection.command.id).toBe(rejected.id)
    expect(rejection.reason).toBe('permanent')
    expect((rejection.error as OutboxRequestError).status).toBe(status)

    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.list('list-1') })
  })

  it('does not send anything while offline', async () => {
    const store = makeStore()
    const transport = vi.fn<OutboxTransport>()
    const engine = makeEngine(store, { transport, isOnline: () => false })

    await engine.enqueue(toggleInput('li-1', true))

    await expect(engine.flush()).resolves.toMatchObject({ status: 'offline', remaining: 1 })
    expect(transport).not.toHaveBeenCalled()
  })

  it('marks the queue busy when another tab holds the flush lock', async () => {
    const { storage } = createMemoryStorage()
    const store = new OutboxStore({ storage, idFactory: sequenceIds('cmd-1') })
    let held = false
    const sharedLock: OutboxLockRunner = {
      async runExclusive<T>(fn: () => Promise<T>) {
        if (held) return { acquired: false }
        held = true
        try {
          return { acquired: true, value: await fn() }
        } finally {
          held = false
        }
      },
    }

    let release!: (value: unknown) => void
    const gate = new Promise<unknown>((resolve) => { release = resolve })
    let calls = 0
    const transport: OutboxTransport = async () => {
      calls += 1
      await gate
      return { success: true }
    }

    const tabA = makeEngine(store, { transport, lock: sharedLock })
    const tabB = makeEngine(store, { transport, lock: sharedLock })
    await tabA.enqueue(toggleInput('li-1', true))

    const flushA = tabA.flush()
    await expect(tabB.flush()).resolves.toMatchObject({ status: 'busy', remaining: 1 })

    release(undefined)
    await expect(flushA).resolves.toMatchObject({ status: 'drained' })
    expect(calls).toBe(1)
    expect(await store.getPendingCount()).toBe(0)
  })

  it('purges every queued command for a revoked household (AC-009)', async () => {
    const store = makeStore()
    const engine = makeEngine(store, { transport: async () => ({ success: true }) })

    await engine.enqueue({ ...addItemInput(), householdId: 'household-1' })
    await engine.enqueue({ ...addItemInput(), householdId: 'household-1' })
    await engine.enqueue({ ...addItemInput(), householdId: 'household-2' })

    await expect(engine.purgeHouseholdFromOutbox('household-1')).resolves.toBe(2)
    const remaining = await engine.getCommands()
    expect(remaining.map((command) => command.householdId)).toEqual(['household-2'])
  })

  it('purges the remaining household queue and cached queries on HOUSEHOLD_ACCESS_REVOKED', async () => {
    const store = makeStore()
    const queryClient = createAppQueryClient()
    const onRejected = vi.fn((_rejection: OutboxRejection) => {})
    let calls = 0

    const transport: OutboxTransport = async () => {
      calls += 1
      if (calls === 1) throw new OutboxRequestError('Revoked', 403, 'HOUSEHOLD_ACCESS_REVOKED')
      return { success: true }
    }

    // Seed the caches a revoked household would otherwise keep rendering.
    queryClient.setQueryData(queryKeys.households(), [{ id: 'household-1' }])
    queryClient.setQueryData(queryKeys.household('household-1'), { id: 'household-1' })
    queryClient.setQueryData(queryKeys.householdOverview(), [{
      id: 'household-1',
      stores: [{ id: 'store-1', lists: [{ id: 'list-1' }] }],
    }])
    queryClient.setQueryData(queryKeys.store('store-1'), {
      id: 'store-1',
      name: 'Market',
      householdId: 'household-1',
    })
    queryClient.setQueryData(queryKeys.items('store-1'), [])
    queryClient.setQueryData(queryKeys.sections('store-1'), [])
    queryClient.setQueryData(queryKeys.list('list-1'), { id: 'list-1', items: [] })

    const engine = makeEngine(store, { transport, queryClient, onRejected })
    await engine.enqueue(addItemInput())
    await engine.enqueue(toggleInput('li-1', true))
    await engine.enqueue({
      type: 'ADD_ITEM',
      listId: 'list-2',
      householdId: 'household-2',
      payload: {
        listId: 'list-2',
        name: 'Bread',
        quantity: 1,
        itemId: 'client-item-2',
        listItemId: 'client-list-item-2',
        sectionId: 'section-1',
      },
    })

    const outcome = await engine.flush()

    // Only the unrelated household's command is replayed; the revoked
    // household's queue is dropped after a single rejection notification.
    expect(calls).toBe(2)
    expect(outcome).toMatchObject({ status: 'drained', processed: 1 })
    expect(onRejected).toHaveBeenCalledTimes(1)
    expect((onRejected.mock.calls[0][0].error as OutboxRequestError).code)
      .toBe('HOUSEHOLD_ACCESS_REVOKED')
    expect(await engine.getPendingCount()).toBe(0)

    for (const key of [
      queryKeys.households(),
      queryKeys.household('household-1'),
      queryKeys.householdOverview(),
      queryKeys.store('store-1'),
      queryKeys.items('store-1'),
      queryKeys.sections('store-1'),
      queryKeys.list('list-1'),
    ]) {
      expect(queryClient.getQueryData(key)).toBeUndefined()
    }
  })
})

describe('drainOutboxForList (Complete Trip gate)', () => {
  it('flushes the list before completion and reports drained', async () => {
    const store = makeStore(['cmd-a', 'cmd-b'])
    const paths: string[] = []
    const engine = makeEngine(store, {
      transport: async (request) => {
        paths.push(requestPath(request))
        return { success: true }
      },
    })

    await engine.enqueue(toggleInput('li-1', true))
    await engine.enqueue({
      type: 'UPDATE_QUANTITY',
      listId: 'list-1',
      payload: { listId: 'list-1', listItemId: 'li-1', quantity: 3 },
    })

    await expect(engine.drainOutboxForList('list-1', 1_000)).resolves.toEqual({
      status: 'drained',
      remaining: 0,
    })
    expect(paths).toHaveLength(2)
    expect(await engine.getPendingCount()).toBe(0)
  })

  it('fails cleanly while offline and keeps every queued edit', async () => {
    const store = makeStore()
    const transport = vi.fn<OutboxTransport>()
    const engine = makeEngine(store, { transport, isOnline: () => false })

    await engine.enqueue(toggleInput('li-1', true))

    await expect(engine.drainOutboxForList('list-1', 1_000)).resolves.toEqual({
      status: 'offline',
      remaining: 1,
    })
    expect(transport).not.toHaveBeenCalled()
    expect(await engine.getPendingCount()).toBe(1)
  })

  it('times out without dropping the pending edits', async () => {
    vi.useFakeTimers()
    const store = makeStore(['cmd-toggle'])
    let calls = 0
    const transport: OutboxTransport = async () => {
      calls += 1
      throw new OutboxRequestError('Server unavailable', 503)
    }

    const engine = makeEngine(store, { transport, isOnline: () => true })
    await engine.enqueue(toggleInput('li-1', true))

    const drain = engine.drainOutboxForList('list-1', 2_000)
    await vi.advanceTimersByTimeAsync(2_100)

    await expect(drain).resolves.toEqual({ status: 'timeout', remaining: 1 })
    expect(calls).toBeGreaterThan(0)
    expect(await engine.getPendingCount()).toBe(1)
  })
})
