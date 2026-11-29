/**
 * Per-account IndexedDB persister for the TanStack Query cache.
 *
 * Each account gets its own IndexedDB database (`grocerun-tq-cache-{accountKey}`)
 * so User B can never hydrate User A's data (AC-009). Corrupt or incompatible
 * entries are deleted and treated as a cache miss, which lets the app refetch
 * from REST instead of white-screening (EC-008). Entries older than the
 * max-age bound are also discarded so a browser that was offline for longer
 * than 30 days converges to current server truth without tombstone limits
 * (AC-011).
 */

import { createStore, del, get, set } from 'idb-keyval'
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client'
import { QUERY_CACHE_MAX_AGE_MS } from './query-client'

export const QUERY_CACHE_DB_PREFIX = 'grocerun-tq-cache'
export const QUERY_CACHE_ENTRY_KEY = 'cache'

/** Build busts persisted caches when the deployed bundle changes. */
export const QUERY_CACHE_BUSTER = (import.meta.env?.VITE_BUILD_TIME as string | undefined) ?? 'dev'

export function queryCacheStoreName(accountKey: string): string {
  return `${QUERY_CACHE_DB_PREFIX}-${accountKey}`
}

export type KeyValueStorage = {
  get: <T>(key: string) => Promise<T | undefined>
  set: <T>(key: string, value: T) => Promise<void>
  del: (key: string) => Promise<void>
}

export function createIdbKeyValueStorage(dbName: string): KeyValueStorage {
  const store = createStore(dbName, 'query-cache')
  return {
    get: <T>(key: string) => get<T>(key, store),
    set: <T>(key: string, value: T) => set(key, value, store),
    del: (key: string) => del(key, store),
  }
}

export type AccountPersisterOptions = {
  storage?: KeyValueStorage
  now?: () => number
  maxAgeMs?: number
}

function isPersistedClient(value: unknown): value is PersistedClient {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<PersistedClient>
  return (
    typeof candidate.timestamp === 'number'
    && typeof candidate.buster === 'string'
    && !!candidate.clientState
    && typeof candidate.clientState === 'object'
    && Array.isArray((candidate.clientState as { queries?: unknown }).queries)
  )
}

export function createAccountPersister(
  accountKey: string,
  options: AccountPersisterOptions = {},
): Persister {
  const storage = options.storage ?? createIdbKeyValueStorage(queryCacheStoreName(accountKey))
  const now = options.now ?? Date.now
  const maxAgeMs = options.maxAgeMs ?? QUERY_CACHE_MAX_AGE_MS

  async function discard(): Promise<void> {
    try { await storage.del(QUERY_CACHE_ENTRY_KEY) } catch { /* storage unavailable */ }
  }

  return {
    persistClient: async (client: PersistedClient) => {
      try {
        await storage.set(QUERY_CACHE_ENTRY_KEY, client)
      } catch {
        // Storage quota/private-mode failures must never crash the app.
      }
    },
    restoreClient: async () => {
      let persisted: unknown
      try {
        persisted = await storage.get<PersistedClient>(QUERY_CACHE_ENTRY_KEY)
      } catch {
        await discard()
        return undefined
      }

      if (persisted === undefined) return undefined

      if (!isPersistedClient(persisted)) {
        await discard()
        return undefined
      }

      if (now() - persisted.timestamp > maxAgeMs) {
        await discard()
        return undefined
      }

      return persisted
    },
    removeClient: discard,
  }
}

/** Wipe the persisted cache for one account (logout / clear-local-cache). */
export async function clearAccountQueryCache(accountKey: string): Promise<void> {
  await createIdbKeyValueStorage(queryCacheStoreName(accountKey)).del(QUERY_CACHE_ENTRY_KEY)
}
