/**
 * List item sync — local-first for active shopping.
 *
 * Pull: client caches all list items for local display.
 * Push: ACCEPTED. Local-first writes for check/uncheck, quantity changes,
 *       add/remove during active shopping.
 *
 *       Push is gated: COMPLETED lists are immutable.
 *       PLANNING mode list item mutations go through REST, not push.
 */

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ZodError } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { SyncPushListItemSchema } from '@grocerun/dto';
import { SyncDeps } from '../sync-deps';
import { pullByAccess } from '../sync-helpers';

import {
  PullResponse,
  PushRow,
  PushResponse,
  SyncCheckpoint,
  SyncDocument,
  withConflictReason,
} from '../sync.types';

export async function pullListItems(
  deps: SyncDeps,
  checkpoint: SyncCheckpoint | null,
  limit: number,
  userId: string,
): Promise<PullResponse> {
  return pullByAccess({
    deps, checkpoint, limit, userId,
    model: deps.prisma.listItem,
    toDoc: listItemToSyncDoc,
    buildBaseFilter: async (d, u) => {
      const ids = await d.getAccessibleStoreIdsForSync(u);
      return ids.length === 0 ? null : { list: { storeId: { in: ids } } };
    },
  });
}

export async function pushListItems(
  deps: SyncDeps,
  rows: PushRow[],
  userId: string,
): Promise<PushResponse> {
  const conflicts: SyncDocument[] = [];

  for (const row of rows) {
    const { newDocumentState, assumedMasterState } = row;

    // Validate document fields against the collection-specific schema
    let doc: { id: string; listId: string; itemId: string; isChecked: boolean; quantity: number; unit?: string | null; purchasedQuantity?: number | null; updatedAt: string; _deleted?: boolean };
    try {
      doc = SyncPushListItemSchema.strict().parse(newDocumentState);
    } catch (err) {
      if (err instanceof ZodError) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'INVALID_PUSH_DOCUMENT',
          message: 'Invalid listItem push document',
          issues: err.issues,
        });
      }
      throw err;
    }

    const id = doc.id;
    const listId = doc.listId;
    const itemId = doc.itemId;

    // Existing rows are always authorized and lifecycle-gated by their
    // canonical parent, never by a client-supplied listId.
    const current = await deps.prisma.listItem.findUnique({ where: { id } });
    const canonicalListId = current?.listId ?? listId;

    const list = await deps.prisma.list.findFirst({
      where: { id: canonicalListId, deleted: false },
      select: { storeId: true, status: true },
    });

    if (!list) {
      // List no longer exists (deleted) or user can't see it — treat as tombstone.
      conflicts.push(withConflictReason({ id, updatedAt: new Date().toISOString(), _deleted: true }, 'DELETED'));
      continue;
    }

    try {
      await deps.verifyStoreAccess(list.storeId, userId);
    } catch (err) {
      if (err instanceof ForbiddenException) {
        conflicts.push(withConflictReason({ id, updatedAt: new Date().toISOString(), _deleted: true }, 'MEMBERSHIP_REVOKED'));
        continue;
      }
      throw err;
    }

    if (list.status === 'COMPLETED') {
      conflicts.push(withConflictReason({ id, updatedAt: new Date().toISOString(), _deleted: true }, 'LIST_COMPLETED'));
      continue;
    }

    if (current && listId !== current.listId) {
      conflicts.push(withConflictReason(listItemToSyncDoc(current), 'CONCURRENT_EDIT'));
      continue;
    }

    if (current && assumedMasterState != null) {
      const assumedAt = new Date(assumedMasterState.updatedAt as string).getTime();
      const actualAt = current.updatedAt.getTime();
      if (assumedAt !== actualAt) {
        conflicts.push(withConflictReason(listItemToSyncDoc(current), 'CONCURRENT_EDIT'));
        continue;
      }
    }

    if (doc._deleted) {
      if (current && !current.deleted) {
        await deps.prisma.listItem.update({
          where: { id },
          data: { deleted: true, deletedAt: new Date() },
        });
      }
    } else if (current) {
      // updatedAt is server-authoritative — never trust the client-supplied
      // timestamp on writes.
      await deps.prisma.listItem.update({
        where: { id },
        data: {
          isChecked: doc.isChecked,
          quantity: doc.quantity,
          unit: doc.unit ?? null,
          purchasedQuantity: doc.purchasedQuantity ?? null,
          deleted: false,
          deletedAt: null,
          updatedAt: new Date(),
        },
      });
    } else {
      // Check for soft-deleted row to restore (unique constraint changed to
      // @@unique([listId, itemId, deleted]) so soft-deleted rows no longer
      // block creation, but we restore in-place for data continuity.
      // This is a conflict: the canonical row exists under a different PK;
      // the client must reconcile or risk a ghost document.
      const softDeleted = await deps.prisma.listItem.findFirst({
        where: { listId, itemId, deleted: true },
      });
      if (softDeleted) {
        const restored = await deps.prisma.listItem.update({
          where: { id: softDeleted.id },
          data: {
            isChecked: doc.isChecked,
            quantity: doc.quantity,
            unit: doc.unit ?? null,
            purchasedQuantity: doc.purchasedQuantity ?? null,
            deleted: false,
            deletedAt: null,
            updatedAt: new Date(),
          },
        });
        conflicts.push(withConflictReason(listItemToSyncDoc(restored), 'DUPLICATE'));
        continue;
      }

      // Guard against a duplicate (listId, itemId) created via a different code
      // path (e.g. the REST addItem endpoint) before this push arrived.
      const duplicate = await deps.prisma.listItem.findFirst({
        where: { listId, itemId, deleted: false },
      });
      if (duplicate) {
        // Return the canonical server row so the client can reconcile.
        conflicts.push(withConflictReason(listItemToSyncDoc(duplicate), 'DUPLICATE'));
        continue;
      }

      // Note: createdAt is intentionally omitted from the create call.
      // It defaults to Prisma @default(now()) (server-authoritative).
      // The client's original createdAt is replaced by the server value
      // on the next pull — this converges after one round-trip.
      try {
        await deps.prisma.listItem.create({
          data: {
            id,
            listId,
            itemId,
            isChecked: doc.isChecked,
            quantity: doc.quantity,
            unit: doc.unit ?? null,
            purchasedQuantity: doc.purchasedQuantity ?? null,
            updatedAt: new Date(),
          },
        });
      } catch (err) {
        // P2002 race-condition safety net: another request created the row
        // between our check and create. Return it as a conflict.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          const canonical = await deps.prisma.listItem.findFirst({
            where: { listId, itemId },
          });
          if (canonical) {
            conflicts.push(withConflictReason(listItemToSyncDoc(canonical), 'DUPLICATE'));
          } else {
            throw err;
          }
          continue;
        }
        throw err;
      }
    }
  }

  return conflicts;
}

function listItemToSyncDoc(row: {
  id: string;
  listId: string;
  itemId: string;
  isChecked: boolean;
  quantity: number;
  createdAt: Date;
  unit: string | null;
  purchasedQuantity: number | null;
  updatedAt: Date;
  deleted: boolean;
}): SyncDocument {
  return {
    id: row.id,
    listId: row.listId,
    itemId: row.itemId,
    isChecked: row.isChecked,
    quantity: row.quantity,
    createdAt: row.createdAt.toISOString(),
    ...(row.unit ? { unit: row.unit } : {}),
    ...(row.purchasedQuantity !== null ? { purchasedQuantity: row.purchasedQuantity } : {}),
    updatedAt: row.updatedAt.toISOString(),
    _deleted: row.deleted,
  };
}
