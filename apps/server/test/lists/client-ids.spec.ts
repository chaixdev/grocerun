/**
 * Behaviour 1.3 — client-generated IDs and idempotent merge on add-item.
 *
 * Covers:
 *   1. POST /lists/items/add persists client-supplied Item.id and ListItem.id.
 *   2. A concurrent duplicate add with idempotentMerge returns the canonical
 *      active ListItem/Item without creating duplicates (200).
 *   3. Without idempotentMerge the duplicate is rejected with 409 LIST_ITEM_EXISTS.
 *   4. A soft-deleted (listId, itemId) row is restored, returning its canonical ID
 *      instead of creating a duplicate row.
 *   5. A client Item.id that already belongs to another store is ignored and a
 *      fresh canonical cuid is returned (never a 500 / P2002).
 *   6. A client ListItem.id that already belongs to another list is ignored for
 *      the same reason.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { INestApplication } from '@nestjs/common';
import {
  createTestApp,
  agent,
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
    .send({ name: 'Client ID Store', householdId })
    .expect(201);
  storeId = storeRes.body.id;

  const sectionRes = await agent(app)
    .post('/sections')
    .send({ name: 'Dairy', storeId })
    .expect(201);
  sectionId = sectionRes.body.id;

  const listRes = await agent(app)
    .post('/lists')
    .send({ storeId, name: 'Client ID List' })
    .expect(201);
  listId = listRes.body.id;
});

describe('Client-generated IDs on POST /lists/items/add', () => {
  it('persists the client itemId and listItemId when creating new rows', async () => {
    const clientItemId = 'client-item-oatmilk';
    const clientListItemId = 'client-li-oatmilk';

    const res = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Oat Milk',
        sectionId,
        quantity: 2,
        unit: 'carton',
        itemId: clientItemId,
        listItemId: clientListItemId,
      })
      .expect(201);

    expect(res.body.id).toBe(clientListItemId);
    expect(res.body.itemId).toBe(clientItemId);
    expect(res.body.quantity).toBe(2);
    expect(res.body.unit).toBe('carton');

    const item = await db(app).item.findUnique({ where: { id: clientItemId } });
    expect(item).toMatchObject({
      id: clientItemId,
      name: 'Oat Milk',
      storeId,
      sectionId,
      deleted: false,
    });

    const listItem = await db(app).listItem.findUnique({ where: { id: clientListItemId } });
    expect(listItem).toMatchObject({
      id: clientListItemId,
      listId,
      itemId: clientItemId,
      deleted: false,
    });
  });
});

describe('idempotentMerge on concurrent duplicate adds', () => {
  it('returns the canonical active item/listItem with 200 and creates no duplicates', async () => {
    const first = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Milk',
        sectionId,
        itemId: 'alice-item',
        listItemId: 'alice-li',
      })
      .expect(201);

    const second = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Milk',
        sectionId,
        itemId: 'bob-item',
        listItemId: 'bob-li',
        idempotentMerge: true,
      })
      .expect(200);

    expect(second.body.id).toBe(first.body.id);
    expect(second.body.itemId).toBe(first.body.itemId);

    expect(
      await db(app).listItem.count({
        where: { listId, itemId: first.body.itemId, deleted: false },
      }),
    ).toBe(1);
    expect(
      await db(app).item.count({ where: { storeId, name: 'Milk', deleted: false } }),
    ).toBe(1);

    // The losing client-generated IDs were never persisted.
    expect(await db(app).item.findUnique({ where: { id: 'bob-item' } })).toBeNull();
    expect(await db(app).listItem.findUnique({ where: { id: 'bob-li' } })).toBeNull();
  });

  it('rejects a duplicate add with 409 LIST_ITEM_EXISTS when merge is not requested', async () => {
    await agent(app)
      .post('/lists/items/add')
      .send({ listId, name: 'Eggs', sectionId })
      .expect(201);

    const res = await agent(app)
      .post('/lists/items/add')
      .send({ listId, name: 'Eggs', sectionId })
      .expect(409);

    expect(res.body.code).toBe('LIST_ITEM_EXISTS');
    expect(await db(app).listItem.count({ where: { listId } })).toBe(1);
  });

  it('restores the soft-deleted (listId, itemId) row and returns its canonical ID', async () => {
    const first = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Yogurt',
        sectionId,
        itemId: 'yogurt-item',
        listItemId: 'yogurt-li',
      })
      .expect(201);

    await agent(app)
      .delete(`/lists/items/${first.body.id}`)
      .expect(200);

    const restored = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Yogurt',
        sectionId,
        quantity: 3,
        itemId: 'yogurt-item',
        listItemId: 'yogurt-li-retry',
        idempotentMerge: true,
      })
      .expect(201);

    expect(restored.body.id).toBe(first.body.id);
    expect(restored.body.itemId).toBe(first.body.itemId);
    expect(restored.body.deleted).toBe(false);
    expect(restored.body.quantity).toBe(3);

    expect(await db(app).listItem.count({ where: { listId } })).toBe(1);
    expect(
      await db(app).listItem.findUnique({ where: { id: 'yogurt-li-retry' } }),
    ).toBeNull();
  });
});

describe('client ID collisions with another store or list', () => {
  it('ignores a client itemId owned by another store and returns a fresh canonical ID', async () => {
    const otherStore = await agent(app)
      .post('/stores')
      .send({ name: 'Other Store', householdId })
      .expect(201);
    const otherSection = await agent(app)
      .post('/sections')
      .send({ name: 'Other Aisle', storeId: otherStore.body.id })
      .expect(201);
    const otherList = await agent(app)
      .post('/lists')
      .send({ storeId: otherStore.body.id, name: 'Other List' })
      .expect(201);

    const seeded = await agent(app)
      .post('/lists/items/add')
      .send({
        listId: otherList.body.id,
        name: 'Collision Source',
        sectionId: otherSection.body.id,
        itemId: 'shared-client-item',
        listItemId: 'other-list-li',
      })
      .expect(201);
    expect(seeded.body.itemId).toBe('shared-client-item');

    const res = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Fresh Item',
        sectionId,
        itemId: 'shared-client-item',
        listItemId: 'fresh-list-li',
      })
      .expect(201);

    expect(res.body.itemId).not.toBe('shared-client-item');

    const created = await db(app).item.findUnique({ where: { id: res.body.itemId } });
    expect(created).toMatchObject({ storeId, name: 'Fresh Item', deleted: false });

    // The original row is untouched.
    const original = await db(app).item.findUnique({ where: { id: 'shared-client-item' } });
    expect(original).toMatchObject({ storeId: otherStore.body.id, name: 'Collision Source' });
  });

  it('ignores a client listItemId owned by another list and returns a fresh canonical ID', async () => {
    const otherList = await db(app).list.create({
      data: { id: 'collision-other-list', name: 'Collision Other List', storeId },
    });

    const seeded = await agent(app)
      .post('/lists/items/add')
      .send({
        listId: otherList.id,
        name: 'Collision Source',
        sectionId,
        listItemId: 'shared-client-li',
      })
      .expect(201);
    expect(seeded.body.id).toBe('shared-client-li');

    const res = await agent(app)
      .post('/lists/items/add')
      .send({
        listId,
        name: 'Fresh Item',
        sectionId,
        listItemId: 'shared-client-li',
      })
      .expect(201);

    expect(res.body.id).not.toBe('shared-client-li');

    const created = await db(app).listItem.findUnique({ where: { id: res.body.id } });
    expect(created).toMatchObject({ listId, deleted: false });

    const original = await db(app).listItem.findUnique({ where: { id: 'shared-client-li' } });
    expect(original).toMatchObject({ listId: otherList.id });
  });
});
