import type { KeyValueStorage } from '@/core/query/persister'
import type { OutboxLockRunner } from '../lock'
import type { OutboxCommandInput } from '../types'

export type MemoryStorage = {
  storage: KeyValueStorage
  map: Map<string, unknown>
}

export function createMemoryStorage(): MemoryStorage {
  const map = new Map<string, unknown>()
  const storage: KeyValueStorage = {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    set: async <T>(key: string, value: T) => {
      map.set(key, value)
    },
    del: async (key: string) => {
      map.delete(key)
    },
  }
  return { storage, map }
}

export function sequenceIds(...ids: string[]): () => string {
  let index = 0
  return () => ids[index++] ?? `cmd-${index}`
}

export const passthroughLock: OutboxLockRunner = {
  async runExclusive<T>(fn: () => Promise<T>) {
    return { acquired: true, value: await fn() }
  },
}

export function addItemInput(overrides: Partial<Extract<OutboxCommandInput, { type: 'ADD_ITEM' }>['payload']> = {}): OutboxCommandInput {
  return {
    type: 'ADD_ITEM',
    listId: 'list-1',
    householdId: 'household-1',
    payload: {
      listId: 'list-1',
      name: 'Oat Milk',
      quantity: 1,
      itemId: 'client-item-1',
      listItemId: 'client-list-item-1',
      sectionId: 'section-1',
      unit: 'carton',
      ...overrides,
    },
  }
}

export function toggleInput(listItemId: string, isChecked: boolean): OutboxCommandInput {
  return {
    type: 'TOGGLE_ITEM',
    listId: 'list-1',
    householdId: 'household-1',
    payload: { listId: 'list-1', listItemId, isChecked },
  }
}
