/**
 * Account-scoped IndexedDB FIFO store for offline commands.
 *
 * - Database name: `grocerun-outbox-{accountKey}-v1`, so User B can never read
 *   or replay User A's queue (AC-009, EC-006).
 * - The queue is a single persisted array, read back in insertion order, which
 *   makes it survive a full offline reload (AC-002).
 * - All mutations are serialized through an in-memory promise chain; across
 *   tabs the flush lock (see `lock.ts`) serializes actual replay.
 * - Corrupt or incompatible payloads clear the entry and behave as an empty
 *   queue instead of white-screening (EC-008).
 */

import { createStore, del, get, set } from 'idb-keyval'
import type { KeyValueStorage } from '@/core/query/persister'
import {
  type OutboxCommand,
  type OutboxCommandInput,
  type OutboxCommandType,
} from './types'

export const OUTBOX_DB_PREFIX = 'grocerun-outbox'
export const OUTBOX_DB_VERSION = 'v1'
export const OUTBOX_STORE_NAME = 'outbox'
export const OUTBOX_ENTRY_KEY = 'commands'
export const OUTBOX_SCHEMA_VERSION = 1

export function outboxStoreName(accountKey: string): string {
  return `${OUTBOX_DB_PREFIX}-${accountKey}-${OUTBOX_DB_VERSION}`
}

export function createIdbOutboxStorage(accountKey: string): KeyValueStorage {
  const store = createStore(outboxStoreName(accountKey), OUTBOX_STORE_NAME)
  return {
    get: <T>(key: string) => get<T>(key, store),
    set: <T>(key: string, value: T) => set(key, value, store),
    del: (key: string) => del(key, store),
  }
}

export type RemapIds = {
  listItemIds?: Map<string, string>
  itemIds?: Map<string, string>
}

type PersistedOutbox = {
  version: number
  commands: OutboxCommand[]
}

const COMMAND_TYPES: ReadonlySet<string> = new Set<OutboxCommandType>([
  'ADD_ITEM',
  'TOGGLE_ITEM',
  'UPDATE_QUANTITY',
  'REMOVE_ITEM',
  'UPDATE_ITEM',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isOutboxCommand(value: unknown): value is OutboxCommand {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string'
    && typeof value.type === 'string'
    && COMMAND_TYPES.has(value.type)
    && isRecord(value.payload)
    && typeof value.createdAt === 'number'
    && typeof value.attempts === 'number'
  )
}

function isPersistedOutbox(value: unknown): value is PersistedOutbox {
  if (!isRecord(value)) return false
  return (
    value.version === OUTBOX_SCHEMA_VERSION
    && Array.isArray(value.commands)
    && value.commands.every(isOutboxCommand)
  )
}

function cloneCommand(command: OutboxCommand): OutboxCommand {
  return { ...command, payload: { ...command.payload } } as OutboxCommand
}

function defaultIdFactory(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function remapCommand(command: OutboxCommand, remap: RemapIds): OutboxCommand {
  switch (command.type) {
    case 'TOGGLE_ITEM': {
      const next = remap.listItemIds?.get(command.payload.listItemId)
      if (!next) return command
      return { ...command, payload: { ...command.payload, listItemId: next } }
    }
    case 'UPDATE_QUANTITY': {
      const next = remap.listItemIds?.get(command.payload.listItemId)
      if (!next) return command
      return { ...command, payload: { ...command.payload, listItemId: next } }
    }
    case 'REMOVE_ITEM': {
      const next = remap.listItemIds?.get(command.payload.listItemId)
      if (!next) return command
      return { ...command, payload: { ...command.payload, listItemId: next } }
    }
    case 'UPDATE_ITEM': {
      const next = remap.itemIds?.get(command.payload.itemId)
      if (!next) return command
      return { ...command, payload: { ...command.payload, itemId: next } }
    }
    case 'ADD_ITEM':
      // The ADD_ITEM payload keeps its client IDs; later references are remapped.
      return command
  }
}

export type OutboxStoreOptions = {
  /** Injectable storage boundary for tests / private-mode fallbacks. */
  storage?: KeyValueStorage
  now?: () => number
  idFactory?: () => string
}

export class OutboxStore {
  private readonly storage: KeyValueStorage
  private readonly now: () => number
  private readonly idFactory: () => string
  private readonly listeners = new Set<() => void>()
  private chain: Promise<void> = Promise.resolve()

  constructor(options: OutboxStoreOptions = {}) {
    if (!options.storage) {
      throw new Error('OutboxStore requires a storage implementation')
    }
    this.storage = options.storage
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? defaultIdFactory
  }

  /** Serialize all reads/writes so callers never observe a torn queue. */
  private withLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task)
    this.chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async discard(): Promise<void> {
    try {
      await this.storage.del(OUTBOX_ENTRY_KEY)
    } catch {
      // Storage unavailable — behave as an empty queue.
    }
  }

  private async readUnlocked(): Promise<OutboxCommand[]> {
    let persisted: unknown
    try {
      persisted = await this.storage.get<unknown>(OUTBOX_ENTRY_KEY)
    } catch {
      await this.discard()
      return []
    }

    if (persisted === undefined || persisted === null) return []

    if (!isPersistedOutbox(persisted)) {
      await this.discard()
      return []
    }

    return persisted.commands.map(cloneCommand)
  }

  private async writeUnlocked(commands: OutboxCommand[]): Promise<void> {
    const payload: PersistedOutbox = {
      version: OUTBOX_SCHEMA_VERSION,
      commands,
    }
    try {
      await this.storage.set(OUTBOX_ENTRY_KEY, payload)
    } catch {
      // Quota/private-mode failures must never crash the app; the in-memory
      // queue returned to the caller still reflects the mutation.
    }
    this.emit()
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // Never let a subscriber break persistence.
      }
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  read(): Promise<OutboxCommand[]> {
    return this.withLock(() => this.readUnlocked())
  }

  getPendingCount(): Promise<number> {
    return this.withLock(async () => (await this.readUnlocked()).length)
  }

  enqueue(input: OutboxCommandInput): Promise<OutboxCommand> {
    return this.withLock(async () => {
      const commands = await this.readUnlocked()
      const listId = input.listId ?? commandListIdFromInput(input)
      const command = {
        ...input,
        id: input.id ?? this.idFactory(),
        listId,
        createdAt: this.now(),
        attempts: 0,
      } as OutboxCommand
      commands.push(command)
      await this.writeUnlocked(commands)
      return cloneCommand(command)
    })
  }

  /**
   * Remove a completed command and, for an `ADD_ITEM` whose canonical server
   * IDs differ from the client IDs, atomically rewrite every remaining queued
   * command that referenced the client IDs (EC-001 / EC-002).
   */
  completeCommand(id: string, remap?: RemapIds): Promise<void> {
    return this.withLock(async () => {
      const commands = await this.readUnlocked()
      const remaining = commands
        .filter((command) => command.id !== id)
        .map((command) => (remap ? remapCommand(command, remap) : command))
      await this.writeUnlocked(remaining)
    })
  }

  removeCommand(id: string): Promise<void> {
    return this.withLock(async () => {
      const commands = await this.readUnlocked()
      await this.writeUnlocked(commands.filter((command) => command.id !== id))
    })
  }

  /** Persist a transient failure so backoff survives reloads. */
  recordAttempt(id: string): Promise<number> {
    return this.withLock(async () => {
      const commands = await this.readUnlocked()
      let attempts = 0
      const next = commands.map((command) => {
        if (command.id !== id) return command
        attempts = command.attempts + 1
        return { ...command, attempts } as OutboxCommand
      })
      await this.writeUnlocked(next)
      return attempts
    })
  }

  /** Drop every command matching a predicate (revocation / logout purge). */
  removeWhere(predicate: (command: OutboxCommand) => boolean): Promise<number> {
    return this.withLock(async () => {
      const commands = await this.readUnlocked()
      const remaining = commands.filter((command) => !predicate(command))
      const removed = commands.length - remaining.length
      if (removed > 0) {
        await this.writeUnlocked(remaining)
      }
      return removed
    })
  }

  clear(): Promise<void> {
    return this.withLock(async () => {
      await this.discard()
      // Notify subscribers so the "N changes pending" pill resets immediately
      // after "Clear local cache & resync" / logout (AC-007).
      this.emit()
    })
  }
}

function commandListIdFromInput(input: OutboxCommandInput): string | undefined {
  switch (input.type) {
    case 'ADD_ITEM':
    case 'TOGGLE_ITEM':
    case 'UPDATE_QUANTITY':
    case 'REMOVE_ITEM':
      return input.payload.listId
    case 'UPDATE_ITEM':
      return input.payload.listId
  }
}
