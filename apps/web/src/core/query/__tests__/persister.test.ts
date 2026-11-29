import { describe, expect, it, vi } from 'vitest'
import type { PersistedClient } from '@tanstack/react-query-persist-client'
import {
  createAccountPersister,
  queryCacheStoreName,
  QUERY_CACHE_DB_PREFIX,
  QUERY_CACHE_ENTRY_KEY,
  type KeyValueStorage,
} from '../persister'
import { createAppQueryClient, QUERY_CACHE_MAX_AGE_MS } from '../query-client'

const DAY_MS = 24 * 60 * 60 * 1000

function makeClient(overrides: Partial<PersistedClient> = {}): PersistedClient {
  return {
    timestamp: Date.now(),
    buster: 'test-buster',
    clientState: { mutations: [], queries: [] },
    ...overrides,
  }
}

type FakeStorage = {
  map: Map<string, unknown>
  get: ReturnType<typeof vi.fn>
  set: ReturnType<typeof vi.fn>
  del: ReturnType<typeof vi.fn>
}

function memoryStorage(initial?: unknown): KeyValueStorage & FakeStorage {
  const map = new Map<string, unknown>()
  if (initial !== undefined) map.set(QUERY_CACHE_ENTRY_KEY, initial)
  const storage = {
    map,
    get: vi.fn(async (key: string) => map.get(key)),
    set: vi.fn(async (key: string, value: unknown) => { map.set(key, value) }),
    del: vi.fn(async (key: string) => { map.delete(key) }),
  }
  return storage as unknown as KeyValueStorage & FakeStorage
}

describe('account query persister', () => {
  it('scopes each account to a distinct IndexedDB store', () => {
    expect(queryCacheStoreName('user-a')).toBe(`${QUERY_CACHE_DB_PREFIX}-user-a`)
    expect(queryCacheStoreName('user-a')).not.toBe(queryCacheStoreName('user-b'))
  })

  it('round-trips a persisted client and isolates accounts', async () => {
    const storageA = memoryStorage()
    const storageB = memoryStorage()
    const persisterA = createAccountPersister('user-a', { storage: storageA })
    const persisterB = createAccountPersister('user-b', { storage: storageB })

    const clientA = makeClient({ clientState: { mutations: [], queries: [{ queryKey: ['a'], queryHash: '["a"]', state: { data: 'A' } }] as never } })
    const clientB = makeClient({ clientState: { mutations: [], queries: [{ queryKey: ['b'], queryHash: '["b"]', state: { data: 'B' } }] as never } })
    await persisterA.persistClient(clientA)
    await persisterB.persistClient(clientB)

    await expect(persisterA.restoreClient()).resolves.toEqual(clientA)
    await expect(persisterB.restoreClient()).resolves.toEqual(clientB)
    expect(storageA.map.get(QUERY_CACHE_ENTRY_KEY)).not.toEqual(storageB.map.get(QUERY_CACHE_ENTRY_KEY))
  })

  it('recovers from a corrupt IndexedDB entry by deleting it and treating it as a miss', async () => {
    const storage = memoryStorage({ unexpected: 'shape' })
    const persister = createAccountPersister('user-a', { storage })

    await expect(persister.restoreClient()).resolves.toBeUndefined()
    expect(storage.del).toHaveBeenCalledWith(QUERY_CACHE_ENTRY_KEY)
  })

  it('recovers when IndexedDB itself throws while reading', async () => {
    const storage = memoryStorage()
    storage.get = vi.fn(async () => { throw new Error('IDB unreadable') })
    const persister = createAccountPersister('user-a', { storage })

    await expect(persister.restoreClient()).resolves.toBeUndefined()
    expect(storage.del).toHaveBeenCalledWith(QUERY_CACHE_ENTRY_KEY)
  })

  it('drops a cache older than 30 days so the query refetches from the server', async () => {
    const now = Date.now()
    const storage = memoryStorage(makeClient({ timestamp: now - 31 * DAY_MS }))
    const persister = createAccountPersister('user-a', {
      storage,
      now: () => now,
      maxAgeMs: QUERY_CACHE_MAX_AGE_MS,
    })

    await expect(persister.restoreClient()).resolves.toBeUndefined()
    expect(storage.del).toHaveBeenCalledWith(QUERY_CACHE_ENTRY_KEY)

    const client = createAppQueryClient()
    const queryFn = vi.fn().mockResolvedValue('fresh-server-data')
    await expect(
      client.fetchQuery({ queryKey: ['lists'], queryFn }),
    ).resolves.toBe('fresh-server-data')
    expect(queryFn).toHaveBeenCalledTimes(1)
  })

  it('keeps a cache that is within the 30-day bound', async () => {
    const now = Date.now()
    const persisted = makeClient({ timestamp: now - 29 * DAY_MS })
    const storage = memoryStorage(persisted)
    const persister = createAccountPersister('user-a', { storage, now: () => now })

    await expect(persister.restoreClient()).resolves.toEqual(persisted)
  })

  it('removes the persisted client on demand', async () => {
    const storage = memoryStorage(makeClient())
    const persister = createAccountPersister('user-a', { storage })

    await persister.removeClient()

    expect(storage.del).toHaveBeenCalledWith(QUERY_CACHE_ENTRY_KEY)
  })
})
