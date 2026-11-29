/**
 * Cleanup of legacy RxDB IndexedDB databases (AC-010).
 *
 * The pre-pivot client kept one `grocerun-{accountKey}-v9` database per
 * account. Those stores are no longer read or written; they are deleted on
 * first load so upgrading browsers do not accumulate dead data. Un-synced
 * writes inside a legacy database are intentionally not migrated.
 */

import type { QueryClient } from '@tanstack/react-query'
import { createIdbOutboxStorage, OUTBOX_ENTRY_KEY } from '@/core/outbox/store'
import { clearAccountQueryCache } from './persister'

/** Only the pre-pivot account-scoped database names match this pattern. */
export const LEGACY_RXDB_DB_PATTERN = /^grocerun-.+-v9$/

type DatabasesApi = {
  databases?: () => Promise<Array<{ name?: string | null }>>
  deleteDatabase: (name: string) => IDBOpenDBRequest
}

function deleteDatabase(indexedDb: DatabasesApi, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDb.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error(`Failed to delete ${name}`))
    // A blocked delete means another tab still holds the connection; the
    // stale database is inert, so treat it as handled rather than hanging
    // the boot path.
    request.onblocked = () => resolve()
  })
}

/**
 * Delete every legacy `grocerun-*-v9` database. Returns the deleted names so
 * callers/tests can observe the cleanup. Never throws: a browser without the
 * `indexedDB.databases()` API (or a blocked delete) degrades to a no-op.
 */
export async function deleteLegacyRxDbDatabases(): Promise<string[]> {
  if (typeof indexedDB === 'undefined') return []

  const indexedDb = indexedDB as unknown as DatabasesApi
  if (typeof indexedDb.databases !== 'function') return []

  let databases: Array<{ name?: string | null }>
  try {
    databases = await indexedDb.databases()
  } catch {
    return []
  }

  const legacyNames = databases
    .map((database) => database.name)
    .filter((name): name is string => typeof name === 'string' && LEGACY_RXDB_DB_PATTERN.test(name))

  const deleted: string[] = []
  for (const name of legacyNames) {
    try {
      await deleteDatabase(indexedDb, name)
      deleted.push(name)
    } catch {
      // Best-effort cleanup — a failed delete must never block app boot.
    }
  }

  return deleted
}

export type ClearLocalDataOptions = {
  queryClient?: QueryClient
}

/**
 * Wipe all local state for one account: the persisted query cache, the
 * command outbox, any in-memory query cache, and legacy RxDB databases.
 * Used by logout, "Clear local cache & resync", and hard-recovery screens.
 */
export async function clearAllLocalData(
  accountKey: string | null | undefined,
  options: ClearLocalDataOptions = {},
): Promise<void> {
  if (accountKey) {
    const outboxStorage = createIdbOutboxStorage(accountKey)
    await Promise.allSettled([
      clearAccountQueryCache(accountKey),
      outboxStorage.del(OUTBOX_ENTRY_KEY),
    ])
  }

  options.queryClient?.clear()
  await deleteLegacyRxDbDatabases()
}
