/**
 * Multi-tab flush lock (EC-006).
 *
 * Uses the Web Locks API (`navigator.locks` with `ifAvailable: true`) so only
 * one tab can replay the shared IndexedDB queue at a time. Browsers without Web
 * Locks fall back to a best-effort localStorage lease. Tests inject either
 * boundary, so no real browser API is required.
 */

export type OutboxLockResult<T> =
  | { acquired: true; value: T }
  | { acquired: false }

export type OutboxLockRunner = {
  runExclusive<T>(fn: () => Promise<T>): Promise<OutboxLockResult<T>>
}

/**
 * Minimal surface of `LockManager` we depend on. `request` invokes the
 * callback with `null` when `ifAvailable` cannot grant the lock.
 */
export type LockManagerLike = {
  request<T>(
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown) => Promise<T | null>,
  ): Promise<T | null>
}

export type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type OutboxLockOptions = {
  lockManager?: LockManagerLike | null
  storage?: StorageLike | null
  lockName?: string
  leaseMs?: number
  now?: () => number
  tokenFactory?: () => string
}

export const DEFAULT_LOCK_LEASE_MS = 30_000

type Lease = { token: string; expiresAt: number }

function readLease(storage: StorageLike, key: string): Lease | null {
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object'
      && parsed !== null
      && typeof (parsed as Lease).token === 'string'
      && typeof (parsed as Lease).expiresAt === 'number'
    ) {
      return parsed as Lease
    }
    return null
  } catch {
    return null
  }
}

function defaultTokenFactory(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `lease-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function createWebLocksRunner(manager: LockManagerLike, lockName: string): OutboxLockRunner {
  return {
    async runExclusive<T>(fn: () => Promise<T>): Promise<OutboxLockResult<T>> {
      const result = await manager.request<T | null>(
        lockName,
        { ifAvailable: true },
        async (lock) => (lock ? fn() : null),
      )
      if (result === null) return { acquired: false }
      return { acquired: true, value: result }
    },
  }
}

function createLeaseRunner(
  storage: StorageLike,
  lockName: string,
  options: Pick<OutboxLockOptions, 'leaseMs' | 'now' | 'tokenFactory'>,
): OutboxLockRunner {
  const key = `grocerun-outbox-lock:${lockName}`
  const leaseMs = options.leaseMs ?? DEFAULT_LOCK_LEASE_MS
  const now = options.now ?? Date.now
  const tokenFactory = options.tokenFactory ?? defaultTokenFactory

  return {
    async runExclusive<T>(fn: () => Promise<T>): Promise<OutboxLockResult<T>> {
      const current = readLease(storage, key)
      if (current && current.expiresAt > now()) {
        return { acquired: false }
      }

      const token = tokenFactory()
      try {
        storage.setItem(key, JSON.stringify({ token, expiresAt: now() + leaseMs }))
      } catch {
        // Storage unavailable — degrade to a best-effort single-flush run.
        return { acquired: true, value: await fn() }
      }

      // Re-read to shrink the race window between two tabs claiming the lease.
      const confirmed = readLease(storage, key)
      if (!confirmed || confirmed.token !== token) {
        return { acquired: false }
      }

      // Keep renewing while `fn()` runs: a flush longer than `leaseMs` (slow
      // cellular) must not let a second tab claim the expired lease (EC-006).
      let renewal: ReturnType<typeof setInterval> | null = null
      try {
        renewal = setInterval(() => {
          const latest = readLease(storage, key)
          if (latest?.token !== token) return
          try {
            storage.setItem(key, JSON.stringify({ token, expiresAt: now() + leaseMs }))
          } catch {
            // Renewal failure leaves the existing lease to expire naturally.
          }
        }, Math.max(1, Math.floor(leaseMs / 3)))

        return { acquired: true, value: await fn() }
      } finally {
        if (renewal !== null) clearInterval(renewal)
        const latest = readLease(storage, key)
        if (latest?.token === token) {
          try {
            storage.removeItem(key)
          } catch {
            // Lease will expire naturally.
          }
        }
      }
    },
  }
}

export function createOutboxLock(
  accountKey: string,
  options: OutboxLockOptions = {},
): OutboxLockRunner {
  const lockName = options.lockName ?? `grocerun-outbox-flush-${accountKey}`

  const manager = options.lockManager !== undefined
    ? options.lockManager
    : (typeof navigator !== 'undefined' && 'locks' in navigator
      ? (navigator.locks as unknown as LockManagerLike)
      : null)

  if (manager) {
    return createWebLocksRunner(manager, lockName)
  }

  const storage = options.storage !== undefined
    ? options.storage
    : (typeof localStorage !== 'undefined' ? localStorage : null)

  if (storage) {
    return createLeaseRunner(storage, lockName, options)
  }

  // No lock primitive available (SSR / exotic test env): run without dedup.
  return {
    async runExclusive<T>(fn: () => Promise<T>): Promise<OutboxLockResult<T>> {
      return { acquired: true, value: await fn() }
    },
  }
}
