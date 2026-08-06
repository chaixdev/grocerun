/**
 * Item sync — hybrid collection.
 *
 * Pull: client caches all items for local display and search.
 * Push: ACCEPTED for item creation during active shopping (add-to-list).
 *       Duplicate (storeId, name) conflicts are canonicalised server-side.
 *       Item metadata updates (name, section, unit, note) go through REST.
 */

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ZodError } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { SyncPushItemSchema } from '@grocerun/dto';
import { SyncDeps } from '../sync-deps';
import {
  PullResponse,
  PushRow,
  PushResponse,
  SyncCheckpoint,
  SyncDocument,
  withConflictReason,
} from '../sync.types';
import { pullByAccess } from '../sync-helpers';

export async function pullItems(
  deps: SyncDeps,
  checkpoint: SyncCheckpoint | null,
  limit: number,
  userId: string,
): Promise<PullResponse> {
  return pullByAccess({
    deps, checkpoint, limit, userId,
    model: deps.prisma.item,
    toDoc: itemToSyncDoc,
    buildBaseFilter: async (d, u) => {
      const ids = await d.getAccessibleStoreIdsForSync(u);
      return ids.length === 0 ? null : { storeId: { in: ids } };
    },
  });
}

export async function pushItems(
  deps: SyncDeps,
  rows: PushRow[],
  userId: string,
): Promise<PushResponse> {
  const conflicts: SyncDocument[] = [];

  for (const row of rows) {
    const { newDocumentState, assumedMasterState } = row;

    // Validate document fields against the collection-specific schema
    let doc: { id: string; name: string; storeId: string; sectionId?: string | null; defaultUnit?: string | null; note?: string | null; purchaseCount?: number; lastPurchased?: string | null; updatedAt: string; _deleted?: boolean };
    try {
      doc = SyncPushItemSchema.strict().parse(newDocumentState);
    } catch (err) {
      if (err instanceof ZodError) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'INVALID_PUSH_DOCUMENT',
          message: 'Invalid item push document',
          issues: err.issues,
        });
      }
      throw err;
    }

    const id = doc.id;
    const storeId = doc.storeId;
    const note = normalizeNote(doc.note);

    try {
      await deps.verifyStoreAccess(storeId, userId);
    } catch (err) {
      if (err instanceof ForbiddenException) {
        // User no longer has access to this store (e.g. left the household).
        // Return a tombstone conflict so RxDB stops retrying this row.
        conflicts.push(withConflictReason({ id, updatedAt: new Date().toISOString(), _deleted: true }, 'MEMBERSHIP_REVOKED'));
        continue;
      }
      throw err;
    }

    const current = await deps.prisma.item.findUnique({ where: { id } });

    if (current && assumedMasterState != null) {
      const assumedAt = new Date(assumedMasterState.updatedAt as string).getTime();
      const actualAt = current.updatedAt.getTime();
      if (assumedAt !== actualAt) {
        conflicts.push(withConflictReason(itemToSyncDoc(current), 'CONCURRENT_EDIT'));
        continue;
      }
    }

    if (doc._deleted) {
      if (current && !current.deleted) {
        await deps.prisma.item.update({
          where: { id },
          data: { deleted: true, deletedAt: new Date() },
        });
      }
    } else if (current) {
      // updatedAt is server-authoritative — never trust the client-supplied
      // timestamp on writes.
      await deps.prisma.item.update({
        where: { id },
        data: {
          name: doc.name,
          sectionId: doc.sectionId ?? null,
          defaultUnit: doc.defaultUnit ?? null,
          note,
          deleted: false,
          deletedAt: null,
          updatedAt: new Date(),
        },
      });
    } else {
      // Check for soft-deleted row to restore (same natural key, different PK).
      // This is a conflict, not success: the canonical row exists under a
      // different ID, and the client must reconcile or risk a ghost document.
      const softDeleted = await deps.prisma.item.findFirst({
        where: { storeId, name: doc.name, deleted: true },
      });
      if (softDeleted) {
        const restored = await deps.prisma.item.update({
          where: { id: softDeleted.id },
          data: {
            name: doc.name,
            sectionId: doc.sectionId ?? null,
            defaultUnit: doc.defaultUnit ?? null,
            note,
            deleted: false,
            deletedAt: null,
            updatedAt: new Date(),
          },
        });
        conflicts.push(withConflictReason(itemToSyncDoc(restored), 'DUPLICATE'));
        continue;
      }

      // Check for active duplicate
      const activeDuplicate = await deps.prisma.item.findFirst({
        where: { storeId, name: doc.name, deleted: false },
      });
      if (activeDuplicate) {
        conflicts.push(withConflictReason(itemToSyncDoc(activeDuplicate), 'DUPLICATE'));
        continue;
      }

      // Race-condition safety net
      try {
        await deps.prisma.item.create({
          data: {
            id,
            name: doc.name,
            storeId,
            sectionId: doc.sectionId ?? null,
            defaultUnit: doc.defaultUnit ?? null,
            note,
            updatedAt: new Date(),
          },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          const existing = await deps.prisma.item.findFirst({
            where: { storeId, name: doc.name },
          });
          if (existing) {
            conflicts.push(withConflictReason(itemToSyncDoc(existing), 'DUPLICATE'));
            continue;
          }
        }
        throw err;
      }
    }
  }

  return conflicts;
}

function normalizeNote(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function itemToSyncDoc(row: {
  id: string;
  name: string;
  storeId: string;
  sectionId: string | null;
  defaultUnit: string | null;
  note: string | null;
  purchaseCount: number;
  createdAt: Date;
  lastPurchased: Date | null;
  updatedAt: Date;
  deleted: boolean;
}): SyncDocument {
  return {
    id: row.id,
    name: row.name,
    storeId: row.storeId,
    ...(row.sectionId ? { sectionId: row.sectionId } : {}),
    ...(row.defaultUnit ? { defaultUnit: row.defaultUnit } : {}),
    ...(row.note ? { note: row.note } : {}),
    purchaseCount: row.purchaseCount,
    createdAt: row.createdAt.toISOString(),
    ...(row.lastPurchased ? { lastPurchased: row.lastPurchased.toISOString() } : {}),
    updatedAt: row.updatedAt.toISOString(),
    _deleted: row.deleted,
  };
}
