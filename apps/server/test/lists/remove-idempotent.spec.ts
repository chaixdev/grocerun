/**
 * Behaviour 1.4 — idempotent DELETE /lists/items/:listItemId.
 *
 * Covers:
 *   1. Deleting an already soft-deleted list item returns 200 { success: true }.
 *   2. Household membership is verified before the idempotent success (non-member 403).
 *   3. Unknown list item returns 404 LIST_ITEM_NOT_FOUND.
 *   4. A completed list still rejects the delete with 400 LIST_COMPLETED.
 *   5. GET /lists/store/:storeId reports `_count.items` excluding soft-deleted rows.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { INestApplication } from '@nestjs/common';
import {
  createTestApp,
  agent,
  agentAs,
  db,
  seedBaseFixtures,
  clearDomainData,
  waitForAppReady,
} from '../helpers';

let app: INestApplication;
let householdId: string;
let storeId: string;
let sectionId: string;
let listId: string;

beforeAll(async () => {
  app = await createTestApp();
  await waitForAppReady(app);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await clearDomainData(db(app));
  const fixtures = await seedBaseFixtures(db(app));
  householdId = fixtures.householdId;

  const storeRes = await agent(app)
    .post('/stores')
    .send({ name: 'Remove Idempotency Store', householdId })
    .expect(201);
  storeId = storeRes.body.id;

  const sectionRes = await agent(app)
    .post('/sections')
    .send({ name: 'Aisle 1', storeId })
    .expect(201);
  sectionId = sectionRes.body.id;

  const listRes = await agent(app)
    .post('/lists')
    .send({ storeId, name: 'Remove Idempotency List' })
    .expect(201);
  listId = listRes.body.id;
});

async function addItem(name = 'Apples'): Promise<string> {
  const res = await agent(app)
    .post('/lists/items/add')
    .send({ listId, name, sectionId })
    .expect(201);
  return res.body.id;
}

async function seedNonMember(): Promise<{ userId: string; email: string }> {
  const identity = { userId: 'remove-outsider', email: 'remove-outsider@grocerun.test' };
  await db(app).user.upsert({
    where: { id: identity.userId },
    update: {},
    create: { id: identity.userId, email: identity.email, name: 'Remove Outsider' },
  });
  return identity;
}

async function listCounts(): Promise<{ itemCount: number; deletedCount: number }> {
  const res = await agent(app).get(`/lists/store/${storeId}`).expect(200);
  const list = res.body.find((row: { id: string }) => row.id === listId);
  return {
    itemCount: list._count.items,
    deletedCount: await db(app).listItem.count({ where: { listId, deleted: true } }),
  };
}

describe('DELETE /lists/items/:listItemId idempotency', () => {
  it('returns 200 when the list item is already soft-deleted', async () => {
    const listItemId = await addItem();

    const first = await agent(app)
      .delete(`/lists/items/${listItemId}`)
      .expect(200);
    expect(first.body).toEqual({ success: true });

    const second = await agent(app)
      .delete(`/lists/items/${listItemId}`)
      .expect(200);
    expect(second.body).toEqual({ success: true });

    const row = await db(app).listItem.findUnique({ where: { id: listItemId } });
    expect(row!.deleted).toBe(true);
    expect(row!.deletedAt).not.toBeNull();
  });

  it('verifies household membership before returning idempotent success', async () => {
    const listItemId = await addItem('Pears');
    await agent(app).delete(`/lists/items/${listItemId}`).expect(200);

    const outsider = await seedNonMember();
    const res = await agentAs(app, outsider)
      .delete(`/lists/items/${listItemId}`)
      .expect(403);

    expect(res.body.code).toBe('HOUSEHOLD_ACCESS_REVOKED');
  });

  it('returns 404 LIST_ITEM_NOT_FOUND for an unknown list item', async () => {
    const res = await agent(app)
      .delete('/lists/items/does-not-exist')
      .expect(404);

    expect(res.body.code).toBe('LIST_ITEM_NOT_FOUND');
  });

  it('returns 400 LIST_COMPLETED when the list is completed', async () => {
    const listItemId = await addItem('Completed Remove');
    await agent(app).delete(`/lists/items/${listItemId}`).expect(200);
    await agent(app).post(`/lists/${listId}/complete`).expect(201);

    const res = await agent(app)
      .delete(`/lists/items/${listItemId}`)
      .expect(400);

    expect(res.body.code).toBe('LIST_COMPLETED');
  });

  it('excludes soft-deleted items from the list `_count.items` badge', async () => {
    const removedListItemId = await addItem('Counted Apples');
    await addItem('Counted Pears');

    const before = await listCounts();
    expect(before.itemCount).toBe(2);
    expect(before.deletedCount).toBe(0);

    await agent(app).delete(`/lists/items/${removedListItemId}`).expect(200);

    const after = await listCounts();
    expect(after.deletedCount).toBe(1);
    expect(after.itemCount).toBe(1);
  });
});
