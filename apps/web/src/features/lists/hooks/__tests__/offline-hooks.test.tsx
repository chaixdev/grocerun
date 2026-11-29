import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { OutboxProvider } from '@/core/outbox'
import type { OutboxEngine, FlushOutcome, DrainOutcome } from '@/core/outbox'
import type { OutboxCommand, OutboxCommandInput } from '@/core/outbox/types'
import { OfflineError } from '@/core/query'
import { queryKeys } from '@/core/query'
import { useListDetail, type ListDetail } from '../useListQueries'
import { useAddItem } from '../useAddItem'
import { useStartShopping } from '../useLists'
import { api } from '@/core/lib/api'

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}))

vi.mock('@/core/lib/api', () => ({
  api: {
    get: vi.fn(() => new Promise(() => undefined)),
    post: vi.fn(() => new Promise(() => undefined)),
    patch: vi.fn(() => new Promise(() => undefined)),
    delete: vi.fn(() => new Promise(() => undefined)),
  },
  ApiError: class ApiError extends Error {},
}))

type FakeEngine = OutboxEngine & {
  commands: OutboxCommand[]
}

function createFakeEngine(): FakeEngine {
  const commands: OutboxCommand[] = []
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())

  const engine: FakeEngine = {
    commands,
    enqueue: vi.fn(async (input: OutboxCommandInput) => {
      const command = {
        ...input,
        id: `cmd-${commands.length + 1}`,
        createdAt: Date.now(),
        attempts: 0,
      } as OutboxCommand
      commands.push(command)
      emit()
      return command
    }),
    getCommands: vi.fn(async () => [...commands]),
    getPendingCount: vi.fn(async () => commands.length),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    flush: vi.fn(async (): Promise<FlushOutcome> => ({ status: 'drained', processed: 0, remaining: 0 })),
    drainOutboxForList: vi.fn(async (): Promise<DrainOutcome> => ({ status: 'drained', remaining: 0 })),
    purgeHouseholdFromOutbox: vi.fn(async () => 0),
    stop: vi.fn(),
  }
  return engine
}

const serverList: ListDetail = {
  id: 'list-1',
  name: 'Weekly shop',
  status: 'SHOPPING',
  updatedAt: '2026-01-01T00:00:00.000Z',
  store: { id: 'store-1', name: 'Market', sections: [] },
  items: [
    {
      id: 'li-1',
      isChecked: false,
      quantity: 1,
      unit: null,
      purchasedQuantity: null,
      item: {
        id: 'it-1',
        name: 'Milk',
        sectionId: null,
        defaultUnit: null,
        note: null,
        purchaseCount: 0,
      },
    },
  ],
}

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: Infinity, retry: false, networkMode: 'offlineFirst' },
      mutations: { networkMode: 'offlineFirst', retry: false },
    },
  })
}

let onLineSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  onLineSpy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
})

afterEach(() => {
  onLineSpy.mockRestore()
})

describe('offline feature hooks', () => {
  it('projects a queued offline toggle onto the cached list detail', async () => {
    const engine = createFakeEngine()
    const queryClient = makeQueryClient()
    queryClient.setQueryData(queryKeys.list('list-1'), serverList)

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <OutboxProvider accountKey="user-1" engine={engine}>
          {children}
        </OutboxProvider>
      </QueryClientProvider>
    )

    const { result } = renderHook(() => useListDetail('list-1'), { wrapper })

    await waitFor(() => expect(result.current.data?.items[0]?.isChecked).toBe(false))

    await act(async () => {
      await engine.enqueue({
        type: 'TOGGLE_ITEM',
        listId: 'list-1',
        payload: { listId: 'list-1', listItemId: 'li-1', isChecked: true },
      })
    })

    await waitFor(() => expect(result.current.data?.items[0]?.isChecked).toBe(true))
    expect(engine.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: 'TOGGLE_ITEM',
      payload: expect.objectContaining({ listItemId: 'li-1', isChecked: true }),
    }))
    expect(queryClient.getQueryData(queryKeys.list('list-1'))).toEqual(serverList)
  })

  it('queues an offline add-item command and shows it optimistically', async () => {
    const engine = createFakeEngine()
    const queryClient = makeQueryClient()
    queryClient.setQueryData(queryKeys.list('list-1'), serverList)

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <OutboxProvider accountKey="user-1" engine={engine}>
          {children}
        </OutboxProvider>
      </QueryClientProvider>
    )

    const { result } = renderHook(() => ({
      list: useListDetail('list-1'),
      addItem: useAddItem(),
    }), { wrapper })

    await waitFor(() => expect(result.current.list.data?.items).toHaveLength(1))

    await act(async () => {
      const added = await result.current.addItem.mutateAsync({
        listId: 'list-1',
        name: 'Eggs',
        sectionId: 'section-dairy',
        quantity: 2,
      })
      expect(added.status).toBe('ADDED')
    })

    await waitFor(() => expect(result.current.list.data?.items).toHaveLength(2))
    expect(result.current.list.data?.items[1]).toMatchObject({
      quantity: 2,
      isChecked: false,
      item: { name: 'Eggs' },
    })
    expect(engine.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: 'ADD_ITEM',
      payload: expect.objectContaining({ name: 'Eggs', quantity: 2 }),
    }))
  })

  it('rejects online-only lifecycle mutations while offline without calling the API', async () => {
    const queryClient = makeQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    const { result } = renderHook(() => useStartShopping(), { wrapper })

    await expect(
      result.current.mutateAsync({ listId: 'list-1', storeId: 'store-1' }),
    ).rejects.toBeInstanceOf(OfflineError)

    expect(api.post).not.toHaveBeenCalled()
  })
})
