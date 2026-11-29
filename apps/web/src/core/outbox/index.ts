/**
 * Public barrel for the Slice 3 FIFO command outbox.
 *
 * Consumers should import from `@/core/outbox` rather than individual modules.
 */

export {
  applyOutboxOverlay,
  applyCatalogOverlay,
} from './overlay'
export {
  createOutboxEngine,
  DEFAULT_BASE_BACKOFF_MS,
  DEFAULT_MAX_BACKOFF_MS,
} from './outbox-engine'
export type {
  DrainOutcome,
  FlushOutcome,
  OutboxEngine,
  OutboxEngineOptions,
  OutboxRejection,
} from './outbox-engine'
export {
  createOutboxLock,
  DEFAULT_LOCK_LEASE_MS,
} from './lock'
export type {
  LockManagerLike,
  OutboxLockOptions,
  OutboxLockResult,
  OutboxLockRunner,
  StorageLike,
} from './lock'
export {
  createIdbOutboxStorage,
  OutboxStore,
  outboxStoreName,
  OUTBOX_DB_PREFIX,
  OUTBOX_DB_VERSION,
  OUTBOX_ENTRY_KEY,
  OUTBOX_SCHEMA_VERSION,
  OUTBOX_STORE_NAME,
} from './store'
export type { OutboxStoreOptions, RemapIds } from './store'
export { defaultOutboxTransport } from './transport'
export {
  commandListId,
  OutboxRequestError,
} from './types'
export type {
  AddItemCommand,
  AddItemPayload,
  CatalogItemSnapshot,
  ListDetailSnapshot,
  ListItemSnapshot,
  OutboxCommand,
  OutboxCommandInput,
  OutboxCommandType,
  OutboxRequest,
  OutboxTransport,
  RemoveItemCommand,
  RemoveItemPayload,
  ToggleItemCommand,
  ToggleItemPayload,
  UpdateItemCommand,
  UpdateItemPayload,
  UpdateQuantityCommand,
  UpdateQuantityPayload,
} from './types'
export { useOutboxCommands } from './useOutboxCommands'
export type { UseOutboxCommandsResult } from './useOutboxCommands'
export {
  OutboxProvider,
  useEnqueueCommand,
  useOutboxEngine,
} from './OutboxProvider'
export type { OutboxProviderProps } from './OutboxProvider'
