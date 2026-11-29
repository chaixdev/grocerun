/**
 * Foreground-only SSE invalidation stream (AC-005, AC-009).
 *
 * - Connects to `GET /api/v1/sync/stream` while the tab is visible.
 * - Closes the EventSource when the tab is hidden so hidden tabs never drain
 *   battery with background streaming.
 * - On `visibilitychange` → visible or `online`, invalidates cached queries and
 *   reconnects so the tab catches up on missed changes.
 * - A watchdog forces a reconnect if no heartbeat/message arrives, and
 *   exponential-free fixed backoff reconnects after errors.
 * - `SYNC_CHANGED` collections become targeted `invalidateQueries()` calls.
 * - `HOUSEHOLD_REMOVED` purges that household's cached queries immediately.
 *
 * Deterministic tests drive `vi.useFakeTimers()`; all timing is injectable.
 */

import type { QueryClient } from '@tanstack/react-query'
import { getAccessToken, getStreamUrl } from '@/core/auth'
import {
  invalidateSyncCollections,
  isSyncCollectionName,
  purgeHouseholdQueries,
  queryKeys,
  type SyncCollectionName,
} from '@/core/query'

export const DEFAULT_SSE_RECONNECT_DELAY_MS = 5_000
export const DEFAULT_SSE_WATCHDOG_MS = 20_000

export type ForegroundSyncStreamOptions = {
  queryClient: QueryClient
  getToken?: () => Promise<string | null>
  streamUrl?: string
  EventSourceImpl?: typeof EventSource
  documentRef?: Document
  windowRef?: Window
  reconnectDelayMs?: number
  watchdogMs?: number
  onHouseholdRemoved?: (householdId: string) => void
}

export type ForegroundSyncStream = {
  stop: () => void
  isOpen: () => boolean
}

function parseCollections(raw: string): SyncCollectionName[] | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !('collections' in parsed)) return null
    const candidate = (parsed as { collections?: unknown }).collections
    if (!Array.isArray(candidate)) return null
    const valid = candidate.filter(isSyncCollectionName)
    return valid.length > 0 ? [...new Set(valid)] : null
  } catch {
    return null
  }
}

export function startForegroundSyncStream(
  options: ForegroundSyncStreamOptions,
): ForegroundSyncStream {
  const {
    queryClient,
    getToken = getAccessToken,
    streamUrl,
    EventSourceImpl,
    documentRef,
    windowRef,
    reconnectDelayMs = DEFAULT_SSE_RECONNECT_DELAY_MS,
    watchdogMs = DEFAULT_SSE_WATCHDOG_MS,
    onHouseholdRemoved,
  } = options

  const doc = documentRef ?? (typeof document !== 'undefined' ? document : undefined)
  const win = windowRef ?? (typeof window !== 'undefined' ? window : undefined)
  const EventSourceCtor = EventSourceImpl
    ?? (typeof EventSource !== 'undefined' ? EventSource : undefined)
  const baseUrl = streamUrl ?? getStreamUrl()

  let source: EventSource | null = null
  let stopped = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null

  function isVisible(): boolean {
    if (!doc) return true
    return doc.visibilityState !== 'hidden' && !doc.hidden
  }

  function clearWatchdog(): void {
    if (watchdogTimer !== null) {
      clearTimeout(watchdogTimer)
      watchdogTimer = null
    }
  }

  function closeSource(): void {
    clearWatchdog()
    if (source) {
      source.close()
      source = null
    }
  }

  function armWatchdog(): void {
    clearWatchdog()
    watchdogTimer = setTimeout(() => {
      watchdogTimer = null
      closeSource()
      scheduleReconnect()
    }, watchdogMs)
  }

  function scheduleReconnect(): void {
    if (stopped || !isVisible()) return
    if (reconnectTimer !== null) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      void connect()
    }, reconnectDelayMs)
  }

  function invalidateAll(): void {
    void queryClient.invalidateQueries({ queryKey: queryKeys.all })
  }

  function handleSyncChanged(raw: string): void {
    const collections = parseCollections(raw)
    if (collections) {
      invalidateSyncCollections(queryClient, collections)
    } else {
      // Malformed/empty/unknown payloads must never leave a client stale.
      invalidateAll()
    }
  }

  function handleHouseholdRemoved(raw: string): void {
    try {
      const data = JSON.parse(raw) as { householdId?: unknown }
      if (typeof data.householdId === 'string') {
        purgeHouseholdQueries(queryClient, data.householdId)
        onHouseholdRemoved?.(data.householdId)
      }
    } catch {
      // Ignore malformed payloads.
    }
  }

  async function connect(): Promise<void> {
    if (stopped || source || !isVisible() || !EventSourceCtor) return

    let token: string | null = null
    try {
      token = await getToken()
    } catch {
      token = null
    }

    // Re-check after the async token lookup — the tab may have hidden or a
    // concurrent connect may have won.
    if (stopped || source || !isVisible()) return

    const params = new URLSearchParams()
    if (token) params.set('token', token)
    const stream = new EventSourceCtor(`${baseUrl}?${params.toString()}`)
    source = stream
    armWatchdog()

    stream.addEventListener('open', armWatchdog)
    stream.addEventListener('message', armWatchdog)
    stream.addEventListener('HEARTBEAT', armWatchdog)
    stream.addEventListener('SYNC_CHANGED', (event) => {
      armWatchdog()
      handleSyncChanged((event as MessageEvent).data)
    })
    stream.addEventListener('HOUSEHOLD_REMOVED', (event) => {
      armWatchdog()
      handleHouseholdRemoved((event as MessageEvent).data)
    })
    stream.onerror = () => {
      closeSource()
      scheduleReconnect()
    }
  }

  function handleVisibleOrOnline(): void {
    if (stopped) return
    if (!isVisible()) {
      closeSource()
      return
    }
    invalidateAll()
    void connect()
  }

  function handleHidden(): void {
    closeSource()
  }

  function handleVisibilityChange(): void {
    if (isVisible()) {
      handleVisibleOrOnline()
    } else {
      handleHidden()
    }
  }

  function handleOffline(): void {
    closeSource()
  }

  doc?.addEventListener('visibilitychange', handleVisibilityChange)
  win?.addEventListener('online', handleVisibleOrOnline)
  win?.addEventListener('offline', handleOffline)

  if (isVisible()) void connect()

  return {
    stop: () => {
      stopped = true
      closeSource()
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      doc?.removeEventListener('visibilitychange', handleVisibilityChange)
      win?.removeEventListener('online', handleVisibleOrOnline)
      win?.removeEventListener('offline', handleOffline)
    },
    isOpen: () => source !== null,
  }
}
