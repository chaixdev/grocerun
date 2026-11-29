import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllLocalData,
  deleteLegacyRxDbDatabases,
  LEGACY_RXDB_DB_PATTERN,
} from '../legacy-cleanup'

type FakeRequest = {
  onsuccess: (() => void) | null
  onerror: (() => void) | null
  onblocked: (() => void) | null
  error: Error | null
}

function installFakeIndexedDb(names: string[]): string[] {
  const deleted: string[] = []
  vi.stubGlobal('indexedDB', {
    databases: vi.fn(async () => names.map((name) => ({ name }))),
    deleteDatabase: vi.fn((name: string) => {
      deleted.push(name)
      const request: FakeRequest = {
        onsuccess: null,
        onerror: null,
        onblocked: null,
        error: null,
      }
      queueMicrotask(() => request.onsuccess?.())
      return request
    }),
  })
  return deleted
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('deleteLegacyRxDbDatabases', () => {
  it('deletes only pre-pivot grocerun-*-v9 databases', async () => {
    const deleted = installFakeIndexedDb([
      'grocerun-user-1-v9',
      'grocerun-account-2-v9',
      'grocerun-tq-cache-user-1',
      'grocerun-outbox-user-1-v1',
      'unrelated-db',
    ])

    const result = await deleteLegacyRxDbDatabases()

    expect(result).toEqual(['grocerun-user-1-v9', 'grocerun-account-2-v9'])
    expect(deleted).toEqual(['grocerun-user-1-v9', 'grocerun-account-2-v9'])
  })

  it('matches the legacy account-scoped database name shape', () => {
    expect(LEGACY_RXDB_DB_PATTERN.test('grocerun-user-1-v9')).toBe(true)
    expect(LEGACY_RXDB_DB_PATTERN.test('grocerun-tq-cache-user-1')).toBe(false)
    expect(LEGACY_RXDB_DB_PATTERN.test('grocerun-outbox-user-1-v1')).toBe(false)
  })

  it('degrades to a no-op when indexedDB.databases() is unavailable', async () => {
    vi.stubGlobal('indexedDB', { deleteDatabase: vi.fn() })

    await expect(deleteLegacyRxDbDatabases()).resolves.toEqual([])
  })
})

describe('clearAllLocalData', () => {
  it('clears the in-memory query cache and legacy databases', async () => {
    const deleted = installFakeIndexedDb(['grocerun-user-1-v9'])
    const queryClient = { clear: vi.fn() }

    await clearAllLocalData(undefined, { queryClient: queryClient as never })

    expect(queryClient.clear).toHaveBeenCalledTimes(1)
    expect(deleted).toEqual(['grocerun-user-1-v9'])
  })
})
