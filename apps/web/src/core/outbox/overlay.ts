/**
 * Pure `select` overlay for pending offline commands (AC-004, EC-001,
 * EC-004, EC-005).
 *
 * The TanStack Query cache always stores raw server truth. The UI renders
 * `applyOutboxOverlay(serverData, pendingCommands)`, so:
 *
 * - a pending edit is visible immediately, even before the flush begins;
 * - an incoming SSE/focus refetch cannot overwrite an in-flight optimistic
 *   edit, because the projection is recomputed on top of fresh server data;
 * - once a command leaves the queue, the server's value takes over with no
 *   cache/outbox drift.
 *
 * The functions are pure: inputs are never mutated and every call returns a
 * fresh object/array.
 */

import {
  commandListId,
  type CatalogItemSnapshot,
  type ListItemSnapshot,
  type OutboxCommand,
} from './types'

function normalizedName(name: string): string {
  return name.trim().toLowerCase()
}

function resolveAlias(aliases: Map<string, string>, id: string): string {
  return aliases.get(id) ?? id
}

function cloneListItem(item: ListItemSnapshot): ListItemSnapshot {
  return { ...item, item: { ...item.item } }
}

/**
 * Project pending list-item and catalog-edit commands onto a server
 * `ListDetail`-shaped value. Returns `undefined` when there is no server value
 * yet (the caller keeps its loading/empty state).
 */
export function applyOutboxOverlay<T extends { id: string; items: ListItemSnapshot[] }>(
  serverList: T | undefined,
  pending: readonly OutboxCommand[],
): T | undefined {
  if (!serverList) return undefined

  const listItemAliases = new Map<string, string>()
  const itemAliases = new Map<string, string>()
  let items = serverList.items.map(cloneListItem)

  for (const command of pending) {
    const targetListId = commandListId(command)
    if (command.type === 'UPDATE_ITEM') {
      // Catalog edits are global unless explicitly scoped to another list.
      if (targetListId && targetListId !== serverList.id) continue
    } else if (targetListId !== serverList.id) {
      continue
    }

    switch (command.type) {
      case 'ADD_ITEM': {
        const payload = command.payload
        const merged = items.find((item) => (
          item.id === payload.listItemId
          || item.item.id === payload.itemId
          || normalizedName(item.item.name) === normalizedName(payload.name)
        ))

        if (merged) {
          // Server merge/restore resolves concurrent duplicate adds to the
          // canonical row; alias later commands so the optimistic UI agrees.
          listItemAliases.set(payload.listItemId, merged.id)
          itemAliases.set(payload.itemId, merged.item.id)
          break
        }

        items.push({
          id: payload.listItemId,
          isChecked: false,
          quantity: payload.quantity,
          unit: payload.unit ?? null,
          purchasedQuantity: null,
          item: {
            id: payload.itemId,
            name: payload.name,
            sectionId: payload.sectionId ?? null,
            defaultUnit: payload.unit ?? null,
            note: null,
          },
        })
        break
      }
      case 'TOGGLE_ITEM': {
        const listItemId = resolveAlias(listItemAliases, command.payload.listItemId)
        const index = items.findIndex((item) => item.id === listItemId)
        if (index < 0) break
        const current = items[index]
        const purchasedQuantity = command.payload.purchasedQuantity !== undefined
          ? command.payload.purchasedQuantity
          : (command.payload.isChecked && current.purchasedQuantity === null
            ? current.quantity
            : current.purchasedQuantity)
        items[index] = {
          ...current,
          isChecked: command.payload.isChecked,
          purchasedQuantity,
        }
        break
      }
      case 'UPDATE_QUANTITY': {
        const listItemId = resolveAlias(listItemAliases, command.payload.listItemId)
        const index = items.findIndex((item) => item.id === listItemId)
        if (index < 0) break
        const current = items[index]
        items[index] = {
          ...current,
          quantity: command.payload.quantity,
          ...(command.payload.unit !== undefined ? { unit: command.payload.unit } : {}),
        }
        break
      }
      case 'REMOVE_ITEM': {
        const listItemId = resolveAlias(listItemAliases, command.payload.listItemId)
        items = items.filter((item) => item.id !== listItemId)
        break
      }
      case 'UPDATE_ITEM': {
        const itemId = resolveAlias(itemAliases, command.payload.itemId)
        const payload = command.payload
        items = items.map((item) => (
          item.item.id === itemId
            ? {
                ...item,
                item: {
                  ...item.item,
                  name: payload.name,
                  sectionId: payload.sectionId ?? null,
                  defaultUnit: payload.defaultUnit ?? null,
                  note: payload.note ?? null,
                },
              }
            : item
        ))
        break
      }
    }
  }

  return { ...serverList, items }
}

/**
 * Project pending catalog-affecting commands onto a server catalog list
 * (`GET /items/store/:storeId`). `ADD_ITEM` creates an optimistic catalog row;
 * `UPDATE_ITEM` edits it. List-item commands are ignored.
 */
export function applyCatalogOverlay<T extends CatalogItemSnapshot>(
  serverCatalog: readonly T[] | undefined,
  pending: readonly OutboxCommand[],
): T[] | undefined {
  if (!serverCatalog) return undefined

  const itemAliases = new Map<string, string>()
  let items: T[] = serverCatalog.map((item) => ({ ...item }))

  for (const command of pending) {
    switch (command.type) {
      case 'ADD_ITEM': {
        const payload = command.payload
        const merged = items.find((item) => (
          item.id === payload.itemId
          || normalizedName(item.name) === normalizedName(payload.name)
        ))

        if (merged) {
          itemAliases.set(payload.itemId, merged.id)
          break
        }

        items = [
          ...items,
          {
            id: payload.itemId,
            name: payload.name,
            sectionId: payload.sectionId ?? null,
            defaultUnit: payload.unit ?? null,
            note: null,
            purchaseCount: 0,
          } as T,
        ]
        break
      }
      case 'UPDATE_ITEM': {
        const itemId = resolveAlias(itemAliases, command.payload.itemId)
        const payload = command.payload
        items = items.map((item) => (
          item.id === itemId
            ? {
                ...item,
                name: payload.name,
                sectionId: payload.sectionId ?? null,
                defaultUnit: payload.defaultUnit ?? null,
                note: payload.note ?? null,
              }
            : item
        ))
        break
      }
      default:
        break
    }
  }

  return items
}
