import { describe, expect, it, vi } from 'vitest'
import {
  OutboxStore,
  outboxStoreName,
  OUTBOX_DB_PREFIX,
  OUTBOX_DB_VERSION,
  OUTBOX_ENTRY_KEY,
  OUTBOX_SCHEMA_VERSION,
} from '../store'
import { addItemInput, createMemoryStorage, sequenceIds } from './helpers'

describe('outbox store', () => {
  it('scopes each account to a distinct IndexedDB database', () => {
    expect(outboxStoreName('user-a')).toBe(`${OUTBOX_DB_PREFIX}-user-a-${OUTBOX_DB_VERSION}`)
    expect(outboxStoreName('user-a')).not.toBe(outboxStoreName('user-b'))
  })

  it('persists the FIFO queue across a simulated reload', async () => {
    const { storage } = createMemoryStorage()
    const firstSession = new OutboxStore({ storage, idFactory: sequenceIds('cmd-1', 'cmd-2') })

    await firstSession.enqueue(addItemInput())
    await firstSession.enqueue({
      type: 'TOGGLE_ITEM',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1', isChecked: true },
    })

    // A fresh instance on the same storage represents a full page reload.
    const reloaded = new OutboxStore({ storage })
    const commands = await reloaded.read()

    expect(commands.map((command) => command.id)).toEqual(['cmd-1', 'cmd-2'])
    expect(commands.map((command) => command.type)).toEqual(['ADD_ITEM', 'TOGGLE_ITEM'])
    expect(commands[0].listId).toBe('list-1')
    expect(commands[0].householdId).toBe('household-1')
    expect(commands[0].attempts).toBe(0)
  })

  it('treats a corrupt or incompatible entry as an empty queue', async () => {
    const { storage, map } = createMemoryStorage()
    map.set(OUTBOX_ENTRY_KEY, { version: OUTBOX_SCHEMA_VERSION, commands: [{ nope: true }] })

    const store = new OutboxStore({ storage })

    await expect(store.read()).resolves.toEqual([])
    expect(map.has(OUTBOX_ENTRY_KEY)).toBe(false)
  })

  it('removes the completed command and remaps remaining client IDs atomically', async () => {
    const { storage } = createMemoryStorage()
    const store = new OutboxStore({ storage, idFactory: sequenceIds('add', 'toggle', 'remove') })

    await store.enqueue(addItemInput())
    await store.enqueue({
      type: 'TOGGLE_ITEM',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1', isChecked: true },
    })
    await store.enqueue({
      type: 'REMOVE_ITEM',
      payload: { listId: 'list-1', listItemId: 'client-list-item-1' },
    })

    await store.completeCommand('add', {
      listItemIds: new Map([['client-list-item-1', 'server-list-item-1']]),
      itemIds: new Map([['client-item-1', 'server-item-1']]),
    })

    const commands = await store.read()
    expect(commands.map((command) => command.id)).toEqual(['toggle', 'remove'])
    for (const command of commands) {
      if (command.type === 'TOGGLE_ITEM' || command.type === 'REMOVE_ITEM') {
        expect(command.payload.listItemId).toBe('server-list-item-1')
      }
    }
  })

  it('drops only commands matching a predicate', async () => {
    const { storage } = createMemoryStorage()
    const store = new OutboxStore({ storage, idFactory: sequenceIds('a', 'b', 'c') })

    await store.enqueue({ ...addItemInput(), householdId: 'h1' })
    await store.enqueue({ ...addItemInput(), householdId: 'h1' })
    await store.enqueue({ ...addItemInput(), householdId: 'h2' })

    await expect(store.removeWhere((command) => command.householdId === 'h1')).resolves.toBe(2)
    const commands = await store.read()
    expect(commands).toHaveLength(1)
    expect(commands[0].householdId).toBe('h2')
  })

  it('notifies subscribers and resets the pending count when cleared', async () => {
    const { storage } = createMemoryStorage()
    const store = new OutboxStore({ storage, idFactory: sequenceIds('cmd-1') })
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    await store.enqueue(addItemInput())
    listener.mockClear()

    await store.clear()

    expect(listener).toHaveBeenCalled()
    await expect(store.getPendingCount()).resolves.toBe(0)

    unsubscribe()
  })
})
