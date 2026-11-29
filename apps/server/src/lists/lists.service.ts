import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AccessService } from '../shared/access.service';
import { IdempotencyService, CommandResult } from '../shared/idempotency.service';
import { SseSyncBroadcastService } from '../shared/sse-sync-broadcast.service';
import { CreateListDto } from './dto/create-list.dto';
import { AddItemDto } from './dto/add-item.dto';
import { ToggleItemDto, UpdateQuantityDto } from './dto/manage-items.dto';
import { SYNC_CHANGE } from '../shared/sync-change';

export interface ListItemWithItem {
  id: string;
  listId: string;
  itemId: string;
  isChecked: boolean;
  quantity: number;
  unit: string | null;
  purchasedQuantity: number | null;
  createdAt: Date;
  updatedAt: Date;
  deleted: boolean;
  deletedAt: Date | null;
  item: {
    id: string;
    name: string;
    storeId: string;
    sectionId: string | null;
    createdAt: Date;
    updatedAt: Date;
    deleted: boolean;
    deletedAt: Date | null;
    purchaseCount: number;
    lastPurchased: Date | null;
    defaultUnit: string | null;
    note: string | null;
  };
}

interface ListItemPatch {
  isChecked?: boolean;
  quantity?: number;
  unit?: string | null;
  purchasedQuantity?: number | null;
}

interface UpdatableListItem {
  quantity: number;
  purchasedQuantity: number | null;
}

function listNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'LIST_NOT_FOUND',
    message: 'List not found',
  });
}

function listItemNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'LIST_ITEM_NOT_FOUND',
    message: 'Item not found',
  });
}

function listCompleted(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'LIST_COMPLETED',
    message: 'List is completed',
  });
}

/**
 * Translate a partial list-item update into a Prisma update payload while
 * preserving the existing "default purchased quantity on first check" rule.
 */
function buildListItemUpdate(
  dto: ListItemPatch,
  current: UpdatableListItem,
): ListItemPatch {
  const data: ListItemPatch = {};

  if (dto.quantity !== undefined) data.quantity = dto.quantity;
  if (dto.unit !== undefined) data.unit = dto.unit;
  if (dto.purchasedQuantity !== undefined) data.purchasedQuantity = dto.purchasedQuantity;

  if (dto.isChecked !== undefined) {
    data.isChecked = dto.isChecked;
    if (dto.purchasedQuantity === undefined) {
      data.purchasedQuantity =
        dto.isChecked && current.purchasedQuantity === null
          ? dto.quantity ?? current.quantity
          : current.purchasedQuantity;
    }
  }

  return data;
}

@Injectable()
export class ListsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private idempotency: IdempotencyService,
    private sseSyncBroadcast: SseSyncBroadcastService,
  ) {}

  /**
   * Returns the client-supplied ID when it is free, otherwise `undefined` so
   * Prisma generates a fresh `cuid()`. A collision with a row in another
   * store/list must never surface as a `P2002` (which the outbox would retry
   * forever); the outbox remaps the canonical ID from the response.
   */
  private async availableClientId(
    clientId: string | undefined,
    findById: (id: string) => Promise<{ id: string } | null>,
  ): Promise<string | undefined> {
    if (!clientId) {
      return undefined;
    }
    const collision = await findById(clientId);
    return collision ? undefined : clientId;
  }

  async createList(dto: CreateListDto, userId: string) {
    await this.access.verifyStoreAccess(dto.storeId, userId);

    const existingList = await this.prisma.list.findFirst({
      where: {
        storeId: dto.storeId,
        deleted: false,
        status: { not: 'COMPLETED' },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existingList) {
      return existingList;
    }

    const list = await this.prisma.list.create({
      data: {
        name: dto.name,
        storeId: dto.storeId,
      },
    });

    this.sseSyncBroadcast.byStore(dto.storeId, SYNC_CHANGE.list, 'list-mutation');

    return list;
  }

  async getLists(storeId: string, userId: string) {
    await this.access.verifyStoreAccess(storeId, userId);

    return this.prisma.list.findMany({
      where: { storeId, deleted: false },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          // Soft-deleted rows stay in the table, but must not inflate the badge.
          select: { items: { where: { deleted: false } } },
        },
      },
    });
  }

  async getActiveListForStore(storeId: string, userId: string) {
    await this.access.verifyStoreAccess(storeId, userId);

    return this.prisma.list.findFirst({
      where: {
        storeId,
        deleted: false,
        status: {
          not: 'COMPLETED',
        },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
  }

  async getList(listId: string, userId: string) {
    const list = await this.prisma.list.findFirst({
      where: { id: listId, deleted: false },
      include: {
        store: {
          include: {
            sections: {
              where: { deleted: false },
              orderBy: { order: 'asc' },
            },
          },
        },
        items: {
          where: { deleted: false },
          orderBy: { createdAt: 'asc' },
          include: {
            item: true,
          },
        },
      },
    });

    if (!list) {
      throw listNotFound();
    }

    await this.access.verifyStoreAccess(list.storeId, userId);

    return list;
  }

  async addItemToList(
    dto: AddItemDto,
    userId: string,
    idempotencyKey?: string,
  ): Promise<CommandResult<ListItemWithItem>> {
    const {
      listId,
      name,
      sectionId,
      quantity = 1,
      unit,
      itemId: clientItemId,
      listItemId: clientListItemId,
      idempotentMerge,
    } = dto;

    let storeId = '';

    const result = await this.idempotency.execute<ListItemWithItem>(
      userId,
      idempotencyKey,
      async (tx) => {
        const list = await tx.list.findFirst({
          where: { id: listId, deleted: false },
        });
        if (!list) {
          throw listNotFound();
        }

        await this.access.verifyStoreAccess(list.storeId, userId, tx);
        storeId = list.storeId;

        if (list.status === 'COMPLETED') {
          throw listCompleted();
        }

        // Resolve the catalog item by natural key first so concurrent offline
        // adds converge on a single canonical row.
        let item = await tx.item.findFirst({
          where: { storeId: list.storeId, name, deleted: false },
        });

        // Honor the client-generated Item.id for a retry of a new item.
        if (!item && clientItemId) {
          const byId = await tx.item.findFirst({
            where: { id: clientItemId, storeId: list.storeId },
          });
          if (byId) {
            item = byId.deleted
              ? await tx.item.update({
                  where: { id: byId.id },
                  data: {
                    deleted: false,
                    deletedAt: null,
                    name,
                    sectionId: sectionId ?? null,
                    defaultUnit: unit ?? null,
                  },
                })
              : byId;
          }
        }

        // Restore a soft-deleted catalog row with the same natural key.
        if (!item) {
          const softDeletedItem = await tx.item.findFirst({
            where: { storeId: list.storeId, name, deleted: true },
          });
          if (softDeletedItem) {
            item = await tx.item.update({
              where: { id: softDeletedItem.id },
              data: {
                deleted: false,
                deletedAt: null,
                sectionId: sectionId ?? null,
                defaultUnit: unit ?? null,
              },
            });
          }
        }

        if (!item) {
          if (sectionId === undefined) {
            throw new BadRequestException({
              statusCode: 400,
              code: 'NEEDS_SECTION',
              message: 'Section selection required for new catalog item',
            });
          }

          // A client ID can collide with a row in another store (offline
          // outbox commands carry client-generated cuids). Never fail the add:
          // fall back to a server-generated cuid and let the outbox remap the
          // canonical ID returned in the response.
          const itemIdForCreate = await this.availableClientId(
            clientItemId,
            (id) => tx.item.findUnique({ where: { id }, select: { id: true } }),
          );

          item = await tx.item.create({
            data: {
              ...(itemIdForCreate ? { id: itemIdForCreate } : {}),
              name,
              storeId: list.storeId,
              sectionId: sectionId ?? null,
              defaultUnit: unit ?? null,
            },
          });
        } else if (unit && unit !== item.defaultUnit) {
          // Auto-learn the default unit from the latest add.
          item = await tx.item.update({
            where: { id: item.id },
            data: { defaultUnit: unit },
          });
        }

        const existingListItem = await tx.listItem.findFirst({
          where: { listId, itemId: item.id, deleted: false },
          include: { item: true },
        });

        if (existingListItem) {
          if (idempotentMerge) {
            // Canonical server IDs: the losing client's IDs are never stored.
            return { statusCode: 200, body: existingListItem };
          }
          throw new ConflictException({
            statusCode: 409,
            code: 'LIST_ITEM_EXISTS',
            message: 'Item already in list',
          });
        }

        // Restore a soft-deleted list item for the natural key or client ID.
        let softDeletedListItem = await tx.listItem.findFirst({
          where: { listId, itemId: item.id, deleted: true },
        });
        if (!softDeletedListItem && clientListItemId) {
          softDeletedListItem = await tx.listItem.findFirst({
            where: { id: clientListItemId, listId, deleted: true },
          });
        }

        if (softDeletedListItem) {
          const restored = await tx.listItem.update({
            where: { id: softDeletedListItem.id },
            data: {
              deleted: false,
              deletedAt: null,
              quantity,
              unit: unit ?? item.defaultUnit,
              isChecked: false,
              purchasedQuantity: null,
            },
            include: { item: true },
          });
          return { statusCode: 201, body: restored };
        }

        const listItemIdForCreate = await this.availableClientId(
          clientListItemId,
          (id) => tx.listItem.findUnique({ where: { id }, select: { id: true } }),
        );

        const created = await tx.listItem.create({
          data: {
            ...(listItemIdForCreate ? { id: listItemIdForCreate } : {}),
            listId,
            itemId: item.id,
            quantity,
            unit: unit ?? item.defaultUnit,
          },
          include: { item: true },
        });

        return { statusCode: 201, body: created };
      },
    );

    if (storeId) {
      this.sseSyncBroadcast.byStore(storeId, SYNC_CHANGE.listItemWithItem, 'list-mutation');
    }

    return result;
  }

  async toggleListItem(
    dto: ToggleItemDto,
    userId: string,
    idempotencyKey?: string,
  ): Promise<CommandResult<{ success: boolean }>> {
    let storeId = '';

    const result = await this.idempotency.execute<{ success: boolean }>(
      userId,
      idempotencyKey,
      async (tx) => {
        const listItem = await tx.listItem.findFirst({
          where: { id: dto.listItemId, deleted: false },
          include: { list: true },
        });
        if (!listItem) {
          throw listItemNotFound();
        }

        await this.access.verifyStoreAccess(listItem.list.storeId, userId, tx);
        storeId = listItem.list.storeId;

        if (listItem.list.status === 'COMPLETED') {
          throw listCompleted();
        }

        await tx.listItem.update({
          where: { id: dto.listItemId },
          data: buildListItemUpdate(
            { isChecked: dto.isChecked, purchasedQuantity: dto.purchasedQuantity },
            listItem,
          ),
        });

        return { statusCode: 200, body: { success: true } };
      },
    );

    if (storeId) {
      this.sseSyncBroadcast.byStore(storeId, SYNC_CHANGE.listItem, 'list-mutation');
    }

    return result;
  }

  async updateListItemQuantity(
    dto: UpdateQuantityDto,
    userId: string,
    idempotencyKey?: string,
  ): Promise<CommandResult<{ success: boolean }>> {
    let storeId = '';

    const result = await this.idempotency.execute<{ success: boolean }>(
      userId,
      idempotencyKey,
      async (tx) => {
        const listItem = await tx.listItem.findFirst({
          where: { id: dto.listItemId, deleted: false },
          include: { list: true },
        });
        if (!listItem) {
          throw listItemNotFound();
        }

        await this.access.verifyStoreAccess(listItem.list.storeId, userId, tx);
        storeId = listItem.list.storeId;

        if (listItem.list.status === 'COMPLETED') {
          throw listCompleted();
        }

        await tx.listItem.update({
          where: { id: dto.listItemId },
          data: buildListItemUpdate(
            { quantity: dto.quantity, unit: dto.unit },
            listItem,
          ),
        });

        return { statusCode: 200, body: { success: true } };
      },
    );

    if (storeId) {
      this.sseSyncBroadcast.byStore(storeId, SYNC_CHANGE.listItem, 'list-mutation');
    }

    return result;
  }

  async removeItemFromList(
    listItemId: string,
    userId: string,
    idempotencyKey?: string,
  ): Promise<CommandResult<{ success: boolean }>> {
    let storeId = '';

    const result = await this.idempotency.execute<{ success: boolean }>(
      userId,
      idempotencyKey,
      async (tx) => {
        // Look up tombstones too so a retried DELETE converges to success.
        const listItem = await tx.listItem.findFirst({
          where: { id: listItemId },
          include: { list: true },
        });
        if (!listItem) {
          throw listItemNotFound();
        }

        // Access is verified before the idempotent success so a revoked member
        // can never mutate a household resource.
        await this.access.verifyStoreAccess(listItem.list.storeId, userId, tx);
        storeId = listItem.list.storeId;

        if (listItem.list.status === 'COMPLETED') {
          throw listCompleted();
        }

        if (listItem.deleted) {
          return { statusCode: 200, body: { success: true } };
        }

        await tx.listItem.update({
          where: { id: listItemId },
          data: { deleted: true, deletedAt: new Date() },
        });

        return { statusCode: 200, body: { success: true } };
      },
    );

    if (storeId) {
      this.sseSyncBroadcast.byStore(storeId, SYNC_CHANGE.listItem, 'list-mutation');
    }

    return result;
  }

  async completeList(listId: string, userId: string) {
    const list = await this.prisma.list.findFirst({
      where: { id: listId, deleted: false },
      include: {
        items: {
          where: { deleted: false },
        },
      },
    });

    if (!list) {
      throw listNotFound();
    }

    await this.access.verifyStoreAccess(list.storeId, userId);

    if (list.status === 'COMPLETED') {
      throw new BadRequestException({
        statusCode: 400,
        code: 'LIST_COMPLETED',
        message: 'List is already completed',
      });
    }

    // Update list status and item stats in a transaction
    await this.prisma.$transaction(async (tx) => {
      // 1. Mark list as completed
      await tx.list.update({
        where: { id: listId },
        data: { status: 'COMPLETED' },
      });

      // 2. Update catalog stats for checked items
      const checkedItems = list.items.filter((i) => i.isChecked);
      for (const listItem of checkedItems) {
        await tx.item.update({
          where: { id: listItem.itemId },
          data: {
            purchaseCount: { increment: 1 },
            lastPurchased: new Date(),
          },
        });
      }
    });

    this.sseSyncBroadcast.byStore(list.storeId, SYNC_CHANGE.completedList, 'list-mutation');

    return { success: true };
  }

  async startShopping(listId: string, userId: string) {
    const list = await this.prisma.list.findFirst({
      where: { id: listId, deleted: false },
    });

    if (!list) {
      throw listNotFound();
    }

    await this.access.verifyStoreAccess(list.storeId, userId);

    if (list.status === 'SHOPPING') {
      return { success: true };
    }

    if (list.status === 'COMPLETED') {
      throw listCompleted();
    }

    if (list.status !== 'PLANNING') {
      throw new BadRequestException('List must be in PLANNING state to start shopping');
    }

    await this.prisma.list.update({
      where: { id: listId },
      data: { status: 'SHOPPING' },
    });

    this.sseSyncBroadcast.byStore(list.storeId, SYNC_CHANGE.list, 'list-mutation');

    return { success: true };
  }

  async cancelShopping(listId: string, userId: string) {
    const list = await this.prisma.list.findFirst({
      where: { id: listId, deleted: false },
    });

    if (!list) {
      throw listNotFound();
    }

    await this.access.verifyStoreAccess(list.storeId, userId);

    if (list.status !== 'SHOPPING') {
      throw new BadRequestException('List must be in SHOPPING state to cancel');
    }

    await this.prisma.list.update({
      where: { id: listId },
      data: { status: 'PLANNING' },
    });

    this.sseSyncBroadcast.byStore(list.storeId, SYNC_CHANGE.list, 'list-mutation');

    return { success: true };
  }
}
