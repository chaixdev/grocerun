import { z } from 'zod'; // Import z from zod
import { SearchItemsSchema, GetTopItemsSchema } from '@grocerun/dto';

import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AccessService } from '../shared/access.service';
import { IdempotencyService, CommandResult } from '../shared/idempotency.service';
import { SseSyncBroadcastService } from '../shared/sse-sync-broadcast.service';
import { UpdateItemDto } from './dto/update-item.dto';
import { SYNC_CHANGE } from '../shared/sync-change';

type SearchItemsParams = z.infer<typeof SearchItemsSchema>;

type GetTopItemsParams = z.infer<typeof GetTopItemsSchema>;

@Injectable()
export class ItemsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private idempotency: IdempotencyService,
    private sseSyncBroadcast: SseSyncBroadcastService,
  ) {}

  async updateItem(
    itemId: string,
    dto: UpdateItemDto,
    userId: string,
    idempotencyKey?: string,
  ): Promise<CommandResult<{ status: string }>> {
    let storeId = '';

    const result = await this.idempotency.execute<{ status: string }>(
      userId,
      idempotencyKey,
      async (tx) => {
        // 1. Get item to obtain storeId, then verify access via shared service
        const item = await tx.item.findFirst({
          where: { id: itemId, deleted: false },
          select: { storeId: true },
        });

        if (!item) {
          throw new NotFoundException({
            statusCode: 404,
            code: 'ITEM_NOT_FOUND',
            message: 'Item not found',
          });
        }

        await this.access.verifyStoreAccess(item.storeId, userId, tx);
        storeId = item.storeId;

        // 2. Update the item
        await tx.item.update({
          where: { id: itemId },
          data: {
            name: dto.name,
            sectionId: dto.sectionId || null,
            defaultUnit: dto.defaultUnit || null,
            note: dto.note || null,
          },
        });

        return { statusCode: 200, body: { status: 'UPDATED' } };
      },
    );

    // 3. Notify other household members via SSE (fire-and-forget —
    //    failure must never block the REST response).
    if (storeId) {
      this.sseSyncBroadcast.byStore(storeId, SYNC_CHANGE.item, 'item-updated');
    }

    return result;
  }

  async searchItems(dto: SearchItemsParams, userId: string) {
    // Verify access to store
    await this.access.verifyStoreAccess(dto.storeId, userId);

    // SQLite raw query for case-insensitive search
    const likePattern = `%${dto.query}%`;

    const items = await this.prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        sectionId: string | null;
        defaultUnit: string | null;
        purchaseCount: number;
      }>
    >`
      SELECT id, name, sectionId, defaultUnit, purchaseCount
      FROM Item
      WHERE storeId = ${dto.storeId}
        AND deleted = 0
        AND LOWER(name) LIKE LOWER(${likePattern})
      ORDER BY purchaseCount DESC, name ASC
      LIMIT 10
    `;

    return items;
  }

  async getTopItems(dto: GetTopItemsParams, userId: string) {
    // Verify access to store
    await this.access.verifyStoreAccess(dto.storeId, userId);

    const items = await this.prisma.item.findMany({
      where: {
        storeId: dto.storeId,
        deleted: false,
        purchaseCount: {
          gte: dto.threshold,
        },
      },
      orderBy: {
        purchaseCount: 'desc',
      },
      take: dto.limit,
      select: {
        id: true,
        name: true,
        sectionId: true,
        defaultUnit: true,
        purchaseCount: true,
      },
    });

    return items;
  }

  async getStoreItems(storeId: string, userId: string) {
    await this.access.verifyStoreAccess(storeId, userId);

    return this.prisma.item.findMany({
      where: {
        storeId,
        deleted: false,
      },
      orderBy: [
        { purchaseCount: 'desc' },
        { name: 'asc' },
      ],
      take: 2000,
      select: {
        id: true,
        name: true,
        storeId: true,
        sectionId: true,
        defaultUnit: true,
        note: true,
        purchaseCount: true,
        lastPurchased: true,
        updatedAt: true,
      },
    });
  }

}
