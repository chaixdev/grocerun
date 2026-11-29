import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createOutboxLock,
  DEFAULT_LOCK_LEASE_MS,
  type LockManagerLike,
  type StorageLike,
} from '../lock'

afterEach(() => {
  vi.useRealTimers()
})

function createSharedStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
    removeItem: (key) => { map.delete(key) },
  }
}

describe('outbox multi-tab lock', () => {
  it('prevents a second tab from acquiring an active localStorage lease', async () => {
    const storage = createSharedStorage()
    const now = () => 1_000
    const lockA = createOutboxLock('user-a', { storage, now, tokenFactory: () => 'tab-a' })
    const lockB = createOutboxLock('user-a', { storage, now, tokenFactory: () => 'tab-b' })

    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })

    const first = lockA.runExclusive(async () => {
      await held
      return 'first'
    })

    await expect(lockB.runExclusive(async () => 'second')).resolves.toEqual({ acquired: false })

    release()
    await expect(first).resolves.toEqual({ acquired: true, value: 'first' })

    // The lease is released once the holder finishes.
    await expect(lockB.runExclusive(async () => 'second')).resolves.toEqual({
      acquired: true,
      value: 'second',
    })
  })

  it('ignores an expired lease', async () => {
    const storage = createSharedStorage()
    storage.setItem(
      'grocerun-outbox-lock:grocerun-outbox-flush-user-a',
      JSON.stringify({ token: 'stale', expiresAt: 1_000 + DEFAULT_LOCK_LEASE_MS }),
    )
    const lock = createOutboxLock('user-a', {
      storage,
      now: () => 1_000 + DEFAULT_LOCK_LEASE_MS + 1,
    })

    await expect(lock.runExclusive(async () => 'ok')).resolves.toEqual({
      acquired: true,
      value: 'ok',
    })
  })

  it('renews the lease during a long flush so a second tab cannot steal it', async () => {
    vi.useFakeTimers()
    const storage = createSharedStorage()
    const leaseMs = 300
    const now = () => Date.now()
    const lockA = createOutboxLock('user-a', {
      storage,
      now,
      leaseMs,
      tokenFactory: () => 'tab-a',
    })
    const lockB = createOutboxLock('user-a', {
      storage,
      now,
      leaseMs,
      tokenFactory: () => 'tab-b',
    })

    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })

    const first = lockA.runExclusive(async () => {
      await held
      return 'first'
    })

    // A flush lasting well past the original lease must keep renewing it.
    await vi.advanceTimersByTimeAsync(leaseMs * 5)

    await expect(lockB.runExclusive(async () => 'second')).resolves.toEqual({ acquired: false })

    release()
    await expect(first).resolves.toEqual({ acquired: true, value: 'first' })

    // Once the holder finishes the renewed lease is released.
    await expect(lockB.runExclusive(async () => 'second')).resolves.toEqual({
      acquired: true,
      value: 'second',
    })
  })

  it('uses the Web Locks API with ifAvailable when available', async () => {
    const request = vi.fn(async (
      _name: string,
      _options: { ifAvailable: boolean },
      callback: (lock: unknown) => Promise<string | null>,
    ) => callback({ name: 'held' }))
    const manager: LockManagerLike = { request } as unknown as LockManagerLike

    const lock = createOutboxLock('user-a', { lockManager: manager })
    await expect(lock.runExclusive(async () => 'web-lock')).resolves.toEqual({
      acquired: true,
      value: 'web-lock',
    })

    expect(request).toHaveBeenCalledWith(
      'grocerun-outbox-flush-user-a',
      { ifAvailable: true },
      expect.any(Function),
    )
  })

  it('reports not-acquired when Web Locks cannot grant the lock', async () => {
    const manager: LockManagerLike = {
      request: async (_name, _options, callback) => callback(null),
    }
    const lock = createOutboxLock('user-a', { lockManager: manager })

    await expect(lock.runExclusive(async () => 'never')).resolves.toEqual({ acquired: false })
  })
})
