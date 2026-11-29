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
    .send({ name: 'Catalog Store', householdId })
    .expect(201);
  storeId = storeRes.body.id;

  const sectionRes = await agent(app)
    .post('/sections')
    .send({ name: 'Dairy', storeId })
    .expect(201);
  sectionId = sectionRes.body.id;
});

describe('GET /items/store/:storeId (Behaviour 1.1)', () => {
  it('returns active catalog items ordered by purchaseCount desc, name asc and excludes soft-deleted items', async () => {
    const lastPurchased = new Date('2026-11-20T10:00:00.000Z');

    const otherStoreRes = await agent(app)
      .post('/stores')
      .send({ name: 'Other Own Store', householdId })
      .expect(201);

    await db(app).item.createMany({
      data: [
        {
          id: 'item-zucchini',
          name: 'Zucchini',
          storeId,
          sectionId,
          defaultUnit: 'pcs',
          note: 'Organic',
          purchaseCount: 2,
          lastPurchased,
        },
        {
          id: 'item-apples',
          name: 'Apples',
          storeId,
          sectionId,
          defaultUnit: 'kg',
          note: null,
          purchaseCount: 2,
          lastPurchased: null,
        },
        {
          id: 'item-milk',
          name: 'Milk',
          storeId,
          sectionId,
          defaultUnit: 'L',
          note: '2%',
          purchaseCount: 5,
          lastPurchased,
        },
        {
          id: 'item-deleted',
          name: 'Deleted Bread',
          storeId,
          sectionId,
          purchaseCount: 99,
          deleted: true,
          deletedAt: new Date(),
        },
        {
          id: 'item-other-store',
          name: 'Foreign Item',
          storeId: otherStoreRes.body.id,
          purchaseCount: 10,
        },
      ],
    });

    const res = await agent(app).get(`/items/store/${storeId}`).expect(200);

    expect(res.body).toHaveLength(3);
    expect(res.body.map((i: { id: string }) => i.id)).toEqual([
      'item-milk',
      'item-apples',
      'item-zucchini',
    ]);

    expect(res.body[0]).toMatchObject({
      id: 'item-milk',
      name: 'Milk',
      storeId,
      sectionId,
      defaultUnit: 'L',
      note: '2%',
      purchaseCount: 5,
      lastPurchased: lastPurchased.toISOString(),
    });
    expect(typeof res.body[0].updatedAt).toBe('string');
  });

  it('blocks non-members with 403 HOUSEHOLD_ACCESS_REVOKED', async () => {
    await db(app).user.upsert({
      where: { id: 'non-member-user' },
      update: {},
      create: { id: 'non-member-user', email: 'nonmember@grocerun.test', name: 'Non Member' },
    });

    const res = await agentAs(app, {
      userId: 'non-member-user',
      email: 'nonmember@grocerun.test',
    })
      .get(`/items/store/${storeId}`)
      .expect(403);

    expect(res.body.code).toBe('HOUSEHOLD_ACCESS_REVOKED');
    expect(res.body.message).toBe('Access denied');
  });

  it('returns 404 NOT_FOUND for a non-existent store', async () => {
    const res = await agent(app).get('/items/store/non-existent-store').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});
