import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/core/query/query-client'
import { queryKeys } from '@/core/query/query-keys'
import {
  DEFAULT_SSE_RECONNECT_DELAY_MS,
  DEFAULT_SSE_WATCHDOG_MS,
  startForegroundSyncStream,
  type ForegroundSyncStream,
} from '../event-stream'

class FakeEventSource {
  static instances: FakeEventSource[] = []

  close = vi.fn()
  onerror: ((event: Event) => void) | null = null
  private listeners = new Map<string, Array<(event: Event) => void>>()

  constructor(public url: string) {
    FakeEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    const listeners = this.listeners.get(type) ?? []
    listeners.push(listener)
    this.listeners.set(type, listeners)
  }

  emit(type: string, data?: string) {
    const event = data === undefined
      ? new Event(type)
      : ({ data } as MessageEvent)
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event)
    }
  }
}

function setVisibility(hidden: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  })
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  })
}

async function flushMicrotasks() {
  await vi.advanceTimersByTimeAsync(0)
}

let stream: ForegroundSyncStream | null = null

function start(queryClient = createAppQueryClient(), overrides: Partial<Parameters<typeof startForegroundSyncStream>[0]> = {}) {
  stream = startForegroundSyncStream({
    queryClient,
    getToken: async () => 'test-token',
    EventSourceImpl: FakeEventSource as unknown as typeof EventSource,
    documentRef: document,
    windowRef: window,
    ...overrides,
  })
  return { queryClient, stream }
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeEventSource.instances = []
  setVisibility(false)
})

afterEach(() => {
  stream?.stop()
  stream = null
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(document, 'hidden')
  Reflect.deleteProperty(window.navigator, 'onLine')
})

describe('foreground SSE stream', () => {
  it('connects with the bearer token in the query string', async () => {
    start()
    await flushMicrotasks()

    expect(FakeEventSource.instances).toHaveLength(1)
    expect(FakeEventSource.instances[0].url).toBe('/api/v1/sync/stream?token=test-token')
  })

  it('closes the EventSource when the document becomes hidden and does not reconnect', async () => {
    start()
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    setVisibility(true)
    document.dispatchEvent(new Event('visibilitychange'))

    expect(source.close).toHaveBeenCalled()
    expect(stream?.isOpen()).toBe(false)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeEventSource.instances).toHaveLength(1)
  })

  it('invalidates cached queries and reconnects when the tab becomes visible', async () => {
    const { queryClient } = start()
    await flushMicrotasks()
    FakeEventSource.instances[0].emit('open')
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    setVisibility(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(FakeEventSource.instances[0].close).toHaveBeenCalled()

    setVisibility(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushMicrotasks()

    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.all })
    expect(FakeEventSource.instances).toHaveLength(2)
  })

  it('invalidates and reconnects on the window online event', async () => {
    const { queryClient } = start()
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    source.onerror?.(new Event('error'))
    window.dispatchEvent(new Event('online'))
    await flushMicrotasks()

    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.all })
    expect(FakeEventSource.instances).toHaveLength(2)
  })

  it('reconnects after the watchdog fires without any heartbeat', async () => {
    start()
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    await vi.advanceTimersByTimeAsync(DEFAULT_SSE_WATCHDOG_MS - 1)
    expect(source.close).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(source.close).toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(DEFAULT_SSE_RECONNECT_DELAY_MS)
    await flushMicrotasks()
    expect(FakeEventSource.instances).toHaveLength(2)
  })

  it('keeps an idle healthy stream open when heartbeats arrive', async () => {
    start()
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    await vi.advanceTimersByTimeAsync(4_000)
    source.emit('HEARTBEAT')
    await vi.advanceTimersByTimeAsync(4_000)
    expect(source.close).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(DEFAULT_SSE_WATCHDOG_MS + 1)
    expect(source.close).toHaveBeenCalled()
  })

  it('invalidates only the query roots named in SYNC_CHANGED', async () => {
    const { queryClient } = start()
    queryClient.setQueryData(queryKeys.lists(), [])
    queryClient.setQueryData(queryKeys.stores(), [])
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    source.emit('SYNC_CHANGED', JSON.stringify({ collections: ['list'] }))
    await Promise.resolve()

    expect(queryClient.getQueryState(queryKeys.lists())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(queryKeys.stores())?.isInvalidated).toBe(false)
  })

  it('invalidates the whole cache for a malformed SYNC_CHANGED payload', async () => {
    const { queryClient } = start()
    queryClient.setQueryData(queryKeys.lists(), [])
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    source.emit('SYNC_CHANGED', 'not-json')
    await Promise.resolve()

    expect(queryClient.getQueryState(queryKeys.lists())?.isInvalidated).toBe(true)
  })

  it('purges household queries and notifies on HOUSEHOLD_REMOVED', async () => {
    const onHouseholdRemoved = vi.fn()
    const { queryClient } = start(createAppQueryClient(), { onHouseholdRemoved })
    queryClient.setQueryData(queryKeys.household('h1'), { id: 'h1' })
    queryClient.setQueryData(queryKeys.householdOverview(), { households: [] })
    queryClient.setQueryData(queryKeys.stores('h1'), [])
    queryClient.setQueryData(queryKeys.lists(), [{ id: 'l1' }])
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    source.emit('HOUSEHOLD_REMOVED', JSON.stringify({ householdId: 'h1' }))

    expect(queryClient.getQueryData(queryKeys.household('h1'))).toBeUndefined()
    expect(queryClient.getQueryData(queryKeys.householdOverview())).toBeUndefined()
    expect(queryClient.getQueryData(queryKeys.stores('h1'))).toBeUndefined()
    expect(queryClient.getQueryData(queryKeys.lists())).toEqual([{ id: 'l1' }])
    expect(onHouseholdRemoved).toHaveBeenCalledWith('h1')
  })

  it('stops reconnecting after stop()', async () => {
    start()
    await flushMicrotasks()
    const source = FakeEventSource.instances[0]
    source.emit('open')

    stream?.stop()
    stream = null
    source.onerror?.(new Event('error'))
    await vi.advanceTimersByTimeAsync(DEFAULT_SSE_RECONNECT_DELAY_MS * 2)

    expect(FakeEventSource.instances).toHaveLength(1)
  })
})
