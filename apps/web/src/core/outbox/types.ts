/**
 * Domain types for the offline command outbox (Slice 3).
 *
 * Every offline-tolerant `Item` / `ListItem` mutation becomes one immutable
 * command. Commands are persisted in an account-scoped IndexedDB store and
 * replayed FIFO so causal order is preserved (EC-001).
 *
 * Client-generated `itemId` / `listItemId` are carried on `ADD_ITEM` so a
 * retry is idempotent and subsequent queued commands can target the optimistic
 * row before the server ever assigns canonical IDs.
 */

export type OutboxCommandType =
  | 'ADD_ITEM'
  | 'TOGGLE_ITEM'
  | 'UPDATE_QUANTITY'
  | 'REMOVE_ITEM'
  | 'UPDATE_ITEM'

export type AddItemPayload = {
  listId: string
  name: string
  quantity: number
  /** Client-generated cuid2-style catalog item ID. */
  itemId: string
  /** Client-generated list item ID. */
  listItemId: string
  sectionId?: string | null
  unit?: string
}

export type ToggleItemPayload = {
  listId: string
  listItemId: string
  isChecked: boolean
  purchasedQuantity?: number
}

export type UpdateQuantityPayload = {
  listId: string
  listItemId: string
  quantity: number
  unit?: string
}

export type RemoveItemPayload = {
  listId: string
  listItemId: string
}

export type UpdateItemPayload = {
  itemId: string
  name: string
  sectionId?: string | null
  defaultUnit?: string | null
  note?: string | null
  /** Optional list scope so a catalog edit can be drained for that list. */
  listId?: string
}

type CommandEnvelope<TType extends OutboxCommandType, TPayload> = {
  /** Stable command ID, also used as the `Idempotency-Key` header. */
  id: string
  type: TType
  payload: TPayload
  createdAt: number
  /** Number of transient flush failures observed for this command. */
  attempts: number
  /** Owning list for drain-before-Complete-Trip (AC-006) and overlay targeting. */
  listId?: string
  /** Owning household for revocation purge (AC-009). */
  householdId?: string
}

export type AddItemCommand = CommandEnvelope<'ADD_ITEM', AddItemPayload>
export type ToggleItemCommand = CommandEnvelope<'TOGGLE_ITEM', ToggleItemPayload>
export type UpdateQuantityCommand = CommandEnvelope<'UPDATE_QUANTITY', UpdateQuantityPayload>
export type RemoveItemCommand = CommandEnvelope<'REMOVE_ITEM', RemoveItemPayload>
export type UpdateItemCommand = CommandEnvelope<'UPDATE_ITEM', UpdateItemPayload>

export type OutboxCommand =
  | AddItemCommand
  | ToggleItemCommand
  | UpdateQuantityCommand
  | RemoveItemCommand
  | UpdateItemCommand

type CommandInputEnvelope<TType extends OutboxCommandType, TPayload> = {
  type: TType
  payload: TPayload
  /** Override the generated command ID (tests / migration). */
  id?: string
  listId?: string
  householdId?: string
}

export type OutboxCommandInput =
  | CommandInputEnvelope<'ADD_ITEM', AddItemPayload>
  | CommandInputEnvelope<'TOGGLE_ITEM', ToggleItemPayload>
  | CommandInputEnvelope<'UPDATE_QUANTITY', UpdateQuantityPayload>
  | CommandInputEnvelope<'REMOVE_ITEM', RemoveItemPayload>
  | CommandInputEnvelope<'UPDATE_ITEM', UpdateItemPayload>

// ---------------------------------------------------------------------------
// HTTP boundary
// ---------------------------------------------------------------------------

export type OutboxRequest = {
  method: 'POST' | 'PATCH' | 'DELETE'
  path: string
  body?: unknown
  headers: Record<string, string>
}

export type OutboxTransport = (request: OutboxRequest) => Promise<unknown>

/**
 * Transport-level failure with a machine-readable HTTP status. Network
 * failures intentionally surface as their original `TypeError` (treated as
 * transient); only an explicit status lets the flusher distinguish a
 * permanent `4xx` rejection from a retryable `5xx`.
 */
export class OutboxRequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message)
    this.name = 'OutboxRequestError'
  }
}

// ---------------------------------------------------------------------------
// Read snapshots the pure overlay projects onto
// ---------------------------------------------------------------------------

export type CatalogItemSnapshot = {
  id: string
  name: string
  sectionId: string | null
  defaultUnit: string | null
  note?: string | null
  purchaseCount?: number
}

export type ListItemSnapshot = {
  id: string
  isChecked: boolean
  quantity: number
  unit: string | null
  purchasedQuantity: number | null
  item: CatalogItemSnapshot
}

export type ListDetailSnapshot = {
  id: string
  items: ListItemSnapshot[]
  [key: string]: unknown
}

/**
 * The list a command belongs to. `UPDATE_ITEM` may be catalog-wide (no list)
 * or scoped to a list; `ADD_ITEM` and list-item mutations always carry one.
 */
export function commandListId(command: OutboxCommand): string | undefined {
  switch (command.type) {
    case 'ADD_ITEM':
    case 'TOGGLE_ITEM':
    case 'UPDATE_QUANTITY':
    case 'REMOVE_ITEM':
      return command.payload.listId
    case 'UPDATE_ITEM':
      return command.payload.listId ?? command.listId
  }
}
