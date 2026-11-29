/**
 * Behaviour 1.1 — enriched household read view consumed by the settings screen
 * (`useSettingsHouseholds()` → `GET /households`).
 *
 * Covers:
 *   1. GET /households returns active members + active invitations per household.
 *   2. GET /households omits households the caller is not a member of.
 *   3. GET /households is reachable under the /api/v1 prefix.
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

describe('GET /households (enriched view)', () => {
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

    const res = await agent(app).get('/households').expect(200);

    const household = res.body.find((row: { id: string }) => row.id === householdId);
    expect(household).toBeDefined();
    expect(household.members.map((m: { userId: string }) => m.userId).sort()).toEqual([
      'household-view-member-2',
      'test-user-id',
    ]);
    expect(
      household.members.find((m: { userId: string }) => m.userId === 'household-view-member-2'),
    ).toMatchObject({
      userId: 'household-view-member-2',
      name: 'Member Two',
      email: 'member2@grocerun.test',
      image: 'https://example.test/avatar-2.png',
    });

    expect(household.invitations).toHaveLength(1);
    expect(household.invitations[0]).toMatchObject({
      id: activeInvitation.id,
      token: 'ACTIVEINV1',
      status: 'ACTIVE',
    });
  });

  it('omits households the caller is not a member of', async () => {
    const outsider = await seedNonMember();

    const res = await agentAs(app, outsider).get('/households').expect(200);

    expect(res.body).toEqual([]);
  });

  it('is reachable under the /api/v1 prefix', async () => {
    const token = makeTestToken();
    const res = await supertest(app.getHttpServer())
      .get('/api/v1/households')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.map((row: { id: string }) => row.id)).toContain(householdId);
  });
});
