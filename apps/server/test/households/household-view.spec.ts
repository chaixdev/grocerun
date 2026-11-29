/**
 * Behaviour 1.1 — enriched household read views.
 *
 * Covers:
 *   1. GET /households/:householdId returns active members + active invitations.
 *   2. GET /households/:householdId returns 403 HOUSEHOLD_ACCESS_REVOKED for non-members.
 *   3. GET /households/:householdId/items returns active items across the
 *      household's stores, sorted by name, excluding soft-deleted and foreign rows.
 *   4. GET /households/:householdId/items returns 403 for non-members.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { INestApplication } from '@nestjs/common';
import supertest from 'supertest';
import {
  createTestApp,
  agent,
  agentAs,
  db,
  makeTestToken,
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
  await db(app).invitation.deleteMany();
  // Remove households left behind by earlier spec files/runs so the member
  // count under test is deterministic.
  await db(app).household.deleteMany({ where: { id: { not: 'test-household-id' } } });
  const fixtures = await seedBaseFixtures(db(app));
  householdId = fixtures.householdId;
  await db(app).household.update({
    where: { id: householdId },
    data: { users: { set: [{ id: fixtures.userId }] } },
  });

  const storeRes = await agent(app)
    .post('/stores')
    .send({ name: 'Household View Store', householdId })
    .expect(201);
  storeId = storeRes.body.id;

  const sectionRes = await agent(app)
    .post('/sections')
    .send({ name: 'Pantry', storeId })
    .expect(201);
  sectionId = sectionRes.body.id;
});

async function seedNonMember(): Promise<{ userId: string; email: string }> {
  const identity = { userId: 'household-view-outsider', email: 'outsider@grocerun.test' };
  await db(app).user.upsert({
    where: { id: identity.userId },
    update: {},
    create: { id: identity.userId, email: identity.email, name: 'Outsider' },
  });
  return identity;
}

describe('GET /households/:householdId (enriched view)', () => {
  it('returns active members and active invitations', async () => {
    await db(app).user.upsert({
      where: { id: 'household-view-member-2' },
      update: {},
      create: {
        id: 'household-view-member-2',
        email: 'member2@grocerun.test',
        name: 'Member Two',
        image: 'https://example.test/avatar-2.png',
      },
    });
    await db(app).household.update({
      where: { id: householdId },
      data: { users: { connect: { id: 'household-view-member-2' } } },
    });

    const activeInvitation = await db(app).invitation.create({
      data: {
        token: 'ACTIVEINV1',
        householdId,
        creatorId: 'test-user-id',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await db(app).invitation.create({
      data: {
        token: 'REVOKEDIN1',
        householdId,
        creatorId: 'test-user-id',
        status: 'REVOKED',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await db(app).invitation.create({
      data: {
        token: 'EXPIREDIN1',
        householdId,
        creatorId: 'test-user-id',
        status: 'EXPIRED',
        expiresAt: new Date(Date.now() - 86_400_000),
      },
    });

    const res = await agent(app).get(`/households/${householdId}`).expect(200);

    expect(res.body.id).toBe(householdId);
    expect(res.body.members.map((m: { userId: string }) => m.userId).sort()).toEqual([
      'household-view-member-2',
      'test-user-id',
    ]);
    expect(
      res.body.members.find((m: { userId: string }) => m.userId === 'household-view-member-2'),
    ).toMatchObject({
      userId: 'household-view-member-2',
      name: 'Member Two',
      email: 'member2@grocerun.test',
      image: 'https://example.test/avatar-2.png',
    });

    expect(res.body.invitations).toHaveLength(1);
    expect(res.body.invitations[0]).toMatchObject({
      id: activeInvitation.id,
      token: 'ACTIVEINV1',
      status: 'ACTIVE',
    });
  });

  it('returns 403 HOUSEHOLD_ACCESS_REVOKED for a non-member', async () => {
    const outsider = await seedNonMember();

    const res = await agentAs(app, outsider)
      .get(`/households/${householdId}`)
      .expect(403);

    expect(res.body.code).toBe('HOUSEHOLD_ACCESS_REVOKED');
    expect(res.body.message).toBe('Access denied');
  });

  it('returns 404 for a non-existent household', async () => {
    const res = await agent(app).get('/households/does-not-exist').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});

describe('GET /households/:householdId/items', () => {
  it('returns active household items sorted by name across stores', async () => {
    const otherStoreRes = await agent(app)
      .post('/stores')
      .send({ name: 'Second Household Store', householdId })
      .expect(201);

    const foreignUser = await db(app).user.upsert({
      where: { id: 'household-view-foreign-owner' },
      update: {},
      create: {
        id: 'household-view-foreign-owner',
        email: 'foreign-owner@grocerun.test',
        name: 'Foreign Owner',
      },
    });
    const foreignHousehold = await db(app).household.create({
      data: {
        id: 'household-view-foreign-household',
        name: 'Foreign Household',
        ownerId: foreignUser.id,
        users: { connect: { id: foreignUser.id } },
      },
    });
    const foreignStore = await db(app).store.create({
      data: {
        id: 'household-view-foreign-store',
        name: 'Foreign Store',
        householdId: foreignHousehold.id,
      },
    });

    await db(app).item.createMany({
      data: [
        {
          id: 'hh-item-zucchini',
          name: 'Zucchini',
          storeId,
          sectionId,
          defaultUnit: 'pcs',
          purchaseCount: 1,
        },
        {
          id: 'hh-item-apples',
          name: 'Apples',
          storeId: otherStoreRes.body.id,
          defaultUnit: 'kg',
          purchaseCount: 5,
        },
        {
          id: 'hh-item-bread',
          name: 'Bread',
          storeId,
          purchaseCount: 3,
          deleted: true,
          deletedAt: new Date(),
        },
        {
          id: 'hh-item-foreign',
          name: 'Caviar',
          storeId: foreignStore.id,
          purchaseCount: 10,
        },
      ],
    });

    const res = await agent(app)
      .get(`/households/${householdId}/items`)
      .expect(200);

    expect(res.body.map((i: { id: string }) => i.id)).toEqual([
      'hh-item-apples',
      'hh-item-zucchini',
    ]);
    expect(res.body[0]).toMatchObject({
      id: 'hh-item-apples',
      name: 'Apples',
      storeId: otherStoreRes.body.id,
      defaultUnit: 'kg',
    });
  });

  it('returns 403 HOUSEHOLD_ACCESS_REVOKED for a non-member', async () => {
    const outsider = await seedNonMember();

    const res = await agentAs(app, outsider)
      .get(`/households/${householdId}/items`)
      .expect(403);

    expect(res.body.code).toBe('HOUSEHOLD_ACCESS_REVOKED');
  });

  it('is reachable under the /api/v1 prefix', async () => {
    const token = makeTestToken();
    await supertest(app.getHttpServer())
      .get(`/api/v1/households/${householdId}/items`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
