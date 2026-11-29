import { describe, expect, it } from 'vitest'
import { applyCatalogOverlay, applyOutboxOverlay } from '../overlay'
import type {
  CatalogItemSnapshot,
  ListDetailSnapshot,
  OutboxCommand,
  OutboxCommandInput,
} from '../types'

let sequence = 0

function makeCommand(input: OutboxCommandInput): OutboxCommand {
  sequence += 1
  return {
    ...input,
    id: input.id ?? `cmd-${sequence}`,
    createdAt: sequence,
    attempts: 0,
  } as OutboxCommand
}

function makeServerList(): ListDetailSnapshot {
  return {
    id: 'list-1',
    status: 'SHOPPING',
    store: { id: 'store-1', name: 'Corner Store', sections: [] },
    items: [
      {
        id: 'li-1',
        isChecked: false,
        quantity: 1,
        unit: null,
        purchasedQuantity: null,
        item: {
          id: 'it-1',
          name: 'Milk',
          sectionId: 'section-dairy',
          defaultUnit: null,
          note: null,
        },
      },
    ],
  }
}

function makeCatalog(): CatalogItemSnapshot[] {
  return [
    {
      id: 'it-1',
      name: 'Milk',
      sectionId: 'section-dairy',
      defaultUnit: null,
      note: null,
      purchaseCount: 3,
    },
  ]
}

describe('applyOutboxOverlay', () => {
  it('projects pending add, toggle, quantity, and catalog edits onto server data', () => {
    const server = makeServerList()
    const pending: OutboxCommand[] = [
      makeCommand({
        type: 'UPDATE_QUANTITY',
        payload: { listId: 'list-1', listItemId: 'li-1', quantity: 3, unit: 'L' },
      }),
      makeCommand({
        type: 'TOGGLE_ITEM',
        payload: { listId: 'list-1', listItemId: 'li-1', isChecked: true },
      }),
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: 'Oat Milk',
          quantity: 2,
          itemId: 'client-item-1',
          listItemId: 'client-list-item-1',
          sectionId: 'section-dairy',
          unit: 'carton',
        },
      }),
      makeCommand({
        type: 'UPDATE_ITEM',
        payload: {
          itemId: 'it-1',
          name: 'Whole Milk',
          sectionId: 'section-dairy',
          defaultUnit: 'gal',
          note: 'Organic',
          listId: 'list-1',
        },
      }),
    ]

    const result = applyOutboxOverlay(server, pending)

    expect(result).toBeDefined()
    const milk = result?.items.find((item) => item.id === 'li-1')
    expect(milk).toMatchObject({
      quantity: 3,
      unit: 'L',
      isChecked: true,
      // First check defaults purchasedQuantity to the current quantity.
      purchasedQuantity: 3,
      item: { id: 'it-1', name: 'Whole Milk', defaultUnit: 'gal', note: 'Organic' },
    })

    const oatMilk = result?.items.find((item) => item.id === 'client-list-item-1')
    expect(oatMilk).toMatchObject({
      isChecked: false,
      quantity: 2,
      unit: 'carton',
      item: { id: 'client-item-1', name: 'Oat Milk', sectionId: 'section-dairy' },
    })
    expect(result?.items).toHaveLength(2)
  })

  it('is pure: never mutates the server snapshot', () => {
    const server = makeServerList()
    const before = JSON.parse(JSON.stringify(server))

    applyOutboxOverlay(server, [
      makeCommand({
        type: 'TOGGLE_ITEM',
        payload: { listId: 'list-1', listItemId: 'li-1', isChecked: true },
      }),
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: 'Snacks',
          quantity: 1,
          itemId: 'client-item-2',
          listItemId: 'client-list-item-2',
        },
      }),
    ])

    expect(server).toEqual(before)
  })

  it('applies add → toggle → quantity to the client-generated IDs (EC-001)', () => {
    const result = applyOutboxOverlay(makeServerList(), [
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: 'Oat Milk',
          quantity: 1,
          itemId: 'client-item-1',
          listItemId: 'client-list-item-1',
        },
      }),
      makeCommand({
        type: 'TOGGLE_ITEM',
        payload: { listId: 'list-1', listItemId: 'client-list-item-1', isChecked: true },
      }),
      makeCommand({
        type: 'UPDATE_QUANTITY',
        payload: { listId: 'list-1', listItemId: 'client-list-item-1', quantity: 2 },
      }),
    ])

    const added = result?.items.find((item) => item.id === 'client-list-item-1')
    expect(added).toMatchObject({
      isChecked: true,
      quantity: 2,
      purchasedQuantity: 1,
    })
  })

  it('ends with no ghost row when an offline add is removed before syncing (EC-005)', () => {
    const result = applyOutboxOverlay(makeServerList(), [
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: 'Snacks',
          quantity: 1,
          itemId: 'client-item-2',
          listItemId: 'client-list-item-2',
        },
      }),
      makeCommand({
        type: 'REMOVE_ITEM',
        payload: { listId: 'list-1', listItemId: 'client-list-item-2' },
      }),
    ])

    expect(result?.items.map((item) => item.id)).toEqual(['li-1'])
  })

  it('merges an add onto an existing server row with the same natural key', () => {
    const result = applyOutboxOverlay(makeServerList(), [
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: '  milk ',
          quantity: 1,
          itemId: 'client-item-3',
          listItemId: 'client-list-item-3',
        },
      }),
      makeCommand({
        type: 'TOGGLE_ITEM',
        payload: { listId: 'list-1', listItemId: 'client-list-item-3', isChecked: true },
      }),
    ])

    expect(result?.items).toHaveLength(1)
    expect(result?.items[0]).toMatchObject({ id: 'li-1', isChecked: true })
  })

  it('keeps pending edits visible over both stale and freshly refetched server data (EC-004)', () => {
    const pending: OutboxCommand[] = [
      makeCommand({
        type: 'TOGGLE_ITEM',
        payload: { listId: 'list-1', listItemId: 'li-1', isChecked: true },
      }),
      makeCommand({
        type: 'UPDATE_QUANTITY',
        payload: { listId: 'list-1', listItemId: 'li-1', quantity: 5 },
      }),
    ]

    const stale = makeServerList()
    const fresh = makeServerList()
    fresh.items[0] = { ...fresh.items[0], quantity: 2, isChecked: false }

    for (const snapshot of [stale, fresh]) {
      const result = applyOutboxOverlay(snapshot, pending)
      expect(result?.items[0]).toMatchObject({ isChecked: true, quantity: 5 })
    }
  })

  it('ignores commands targeting another list', () => {
    const result = applyOutboxOverlay(makeServerList(), [
      makeCommand({
        type: 'TOGGLE_ITEM',
        payload: { listId: 'list-2', listItemId: 'li-1', isChecked: true },
      }),
    ])

    expect(result?.items[0]).toMatchObject({ isChecked: false })
  })

  it('returns undefined when the server value is not available yet', () => {
    expect(applyOutboxOverlay(undefined, [])).toBeUndefined()
  })
})

describe('applyCatalogOverlay', () => {
  it('projects pending catalog adds and edits without mutating server data', () => {
    const catalog = makeCatalog()
    const before = JSON.parse(JSON.stringify(catalog))

    const result = applyCatalogOverlay(catalog, [
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: 'Oat Milk',
          quantity: 1,
          itemId: 'client-item-1',
          listItemId: 'client-list-item-1',
          sectionId: 'section-dairy',
          unit: 'carton',
        },
      }),
      makeCommand({
        type: 'UPDATE_ITEM',
        payload: { itemId: 'it-1', name: 'Whole Milk', sectionId: 'section-dairy', note: 'Organic' },
      }),
    ])

    expect(result?.map((item) => item.name)).toEqual(['Whole Milk', 'Oat Milk'])
    expect(result?.find((item) => item.id === 'it-1')).toMatchObject({
      name: 'Whole Milk',
      note: 'Organic',
    })
    expect(catalog).toEqual(before)
  })

  it('merges an add by natural key and aliases later edits to the canonical item', () => {
    const result = applyCatalogOverlay(makeCatalog(), [
      makeCommand({
        type: 'ADD_ITEM',
        payload: {
          listId: 'list-1',
          name: 'Milk',
          quantity: 1,
          itemId: 'client-item-9',
          listItemId: 'client-list-item-9',
        },
      }),
      makeCommand({
        type: 'UPDATE_ITEM',
        payload: { itemId: 'client-item-9', name: 'Milk 2%' },
      }),
    ])

    expect(result).toHaveLength(1)
    expect(result?.[0]).toMatchObject({ id: 'it-1', name: 'Milk 2%' })
  })
})
