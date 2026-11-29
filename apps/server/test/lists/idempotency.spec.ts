/**
 * Behaviour 1.2 — Idempotency-Key replay on the live outbox mutation routes.
 *
 * Covers:
 *   1. POST   /lists/items/add               replays the exact 201 response.
 *   2. PATCH  /lists/items/toggle            replays the exact 200 response.
 *   3. PATCH  /lists/items/quantity          replays the exact 200 response.
 *   4. DELETE /lists/items/:listItemId       replays the exact 200 response.
 *   5. PATCH  /items/:itemId                 replays the exact 200 response.
 *   6. A 4xx failure is never cached; retrying the key after the request becomes
 *      valid executes again and succeeds.
 *   7. Keys are scoped per user — a second member reusing the same key executes.
 *   8. Concurrent duplicate delivery does not duplicate rows.
 *   9. Command results older than the 7-day retention window are lazily pruned.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { INestApplication } from '@nestjs/common';
import { IdempotencyService } from '../../src/shared/idempotency.service';
import {
  createTestApp,
  agent,
  agentAs,
  db,
  seedBaseFixtures,
  seedSecondMember,
  clearDomainData,
  waitForAppReady,
  TEST_USER_ID_2,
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
  await seedSecondMember(db(app));

  const storeRes = await agent(app)
    .post('/stores')
    .send({ name: 'Idempotency Store', householdId })
    .expect(201);
  storeId = storeRes.body.id;

  const sectionRes = await agent(app)
    .post('/sections')
    .send({ name: 'Dairy', storeId })
    .expect(201);
  sectionId = sectionRes.body.id;

  const listRes = await agent(app)
    .post('/lists')
    .send({ storeId, name: 'Idempotency List' })
    .expect(201);
  listId = listRes.body.id;
});

async function addItem(name = 'Milk'): Promise<{ listItemId: string; itemId: string }> {
  const res = await agent(app)
    .post('/lists/items/add')
    .send({ listId, name, sectionId })
    .expect(201);
  return { listItemId: res.body.id, itemId: res.body.itemId };
}

describe('Idempotency-Key replay', () => {
  it('replays the exact 201 for POST /lists/items/add without duplicating rows', async () => {
    const key = 'cmd-add-milk';
    const payload = { listId, name: 'Milk', sectionId, quantity: 2 };

    const first = await agent(app)
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send(payload)
      .expect(201);

    const second = await agent(app)
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send(payload)
      .expect(201);

    expect(second.body).toEqual(first.body);
    expect(await db(app).listItem.count({ where: { listId } })).toBe(1);
    expect(
      await db(app).item.count({ where: { storeId, name: 'Milk', deleted: false } }),
    ).toBe(1);
    expect(
      await db(app).processedCommand.count({ where: { userId: 'test-user-id', key } }),
    ).toBe(1);
  });

  it('replays the exact 200 for PATCH /lists/items/toggle', async () => {
    const { listItemId } = await addItem();
    const key = 'cmd-toggle-milk';

    const first = await agent(app)
      .patch('/lists/items/toggle')
      .set('Idempotency-Key', key)
      .send({ listItemId, isChecked: true })
      .expect(200);

    const second = await agent(app)
      .patch('/lists/items/toggle')
      .set('Idempotency-Key', key)
      .send({ listItemId, isChecked: true })
      .expect(200);

    expect(second.body).toEqual(first.body);

    // A different key executes again and mutates state.
    await agent(app)
      .patch('/lists/items/toggle')
      .set('Idempotency-Key', 'cmd-toggle-milk-2')
      .send({ listItemId, isChecked: false })
      .expect(200);

    const row = await db(app).listItem.findUnique({ where: { id: listItemId } });
    expect(row!.isChecked).toBe(false);
  });

  it('replays the exact 200 for PATCH /lists/items/quantity', async () => {
    const { listItemId } = await addItem('Bread');
    const key = 'cmd-quantity-bread';

    const first = await agent(app)
      .patch('/lists/items/quantity')
      .set('Idempotency-Key', key)
      .send({ listItemId, quantity: 3 })
      .expect(200);

    const second = await agent(app)
      .patch('/lists/items/quantity')
      .set('Idempotency-Key', key)
      .send({ listItemId, quantity: 3 })
      .expect(200);

    expect(second.body).toEqual(first.body);

    await agent(app)
      .patch('/lists/items/quantity')
      .set('Idempotency-Key', 'cmd-quantity-bread-2')
      .send({ listItemId, quantity: 4 })
      .expect(200);

    const row = await db(app).listItem.findUnique({ where: { id: listItemId } });
    expect(row!.quantity).toBe(4);
  });

  it('replays the exact 200 for DELETE /lists/items/:listItemId', async () => {
    const { listItemId } = await addItem('Butter');
    const key = 'cmd-remove-butter';

    const first = await agent(app)
      .delete(`/lists/items/${listItemId}`)
      .set('Idempotency-Key', key)
      .expect(200);

    const second = await agent(app)
      .delete(`/lists/items/${listItemId}`)
      .set('Idempotency-Key', key)
      .expect(200);

    expect(second.body).toEqual(first.body);
    expect(second.body).toEqual({ success: true });

    const row = await db(app).listItem.findUnique({ where: { id: listItemId } });
    expect(row!.deleted).toBe(true);
  });

  it('replays the exact 200 for PATCH /items/:itemId', async () => {
    const { itemId } = await addItem('Butter');
    const key = 'cmd-edit-butter';

    const first = await agent(app)
      .patch(`/items/${itemId}`)
      .set('Idempotency-Key', key)
      .send({ name: 'Salted Butter', note: 'Irish' })
      .expect(200);

    const second = await agent(app)
      .patch(`/items/${itemId}`)
      .set('Idempotency-Key', key)
      .send({ name: 'Salted Butter', note: 'Irish' })
      .expect(200);

    expect(second.body).toEqual(first.body);

    const row = await db(app).item.findUnique({ where: { id: itemId } });
    expect(row!.name).toBe('Salted Butter');
    expect(row!.note).toBe('Irish');
    expect(
      await db(app).processedCommand.count({ where: { userId: 'test-user-id', key } }),
    ).toBe(1);
  });

  it('never caches a 4xx: retrying the same key after the request becomes valid succeeds', async () => {
    const key = 'cmd-retry-after-400';

    const failed = await agent(app)
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send({ listId, name: 'Oat Milk' })
      .expect(400);
    expect(failed.body.code).toBe('NEEDS_SECTION');

    const succeeded = await agent(app)
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send({ listId, name: 'Oat Milk', sectionId })
      .expect(201);
    expect(succeeded.body.item.name).toBe('Oat Milk');

    expect(
      await db(app).processedCommand.count({ where: { userId: 'test-user-id', key } }),
    ).toBe(1);
  });

  it('scopes keys per user: a second member reusing the same key executes', async () => {
    const key = 'shared-command-key';

    const mine = await agent(app)
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send({ listId, name: 'Milk', sectionId })
      .expect(201);

    const theirs = await agentAs(app, {
      userId: TEST_USER_ID_2,
      email: 'test2@grocerun.test',
    })
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send({ listId, name: 'Eggs', sectionId })
      .expect(201);

    expect(theirs.body.id).not.toBe(mine.body.id);
    expect(await db(app).listItem.count({ where: { listId } })).toBe(2);
    expect(
      await db(app).processedCommand.count({ where: { key } }),
    ).toBe(2);
  });

  it('handles concurrent duplicate delivery without duplicating rows', async () => {
    const key = 'cmd-concurrent-add';
    const payload = { listId, name: 'Concurrent Milk', sectionId };

    const [a, b] = await Promise.all([
      agent(app)
        .post('/lists/items/add')
        .set('Idempotency-Key', key)
        .send(payload),
      agent(app)
        .post('/lists/items/add')
        .set('Idempotency-Key', key)
        .send(payload),
    ]);

    expect([200, 201]).toContain(a.status);
    expect([200, 201]).toContain(b.status);
    expect(a.body.id).toBe(b.body.id);
    expect(await db(app).listItem.count({ where: { listId } })).toBe(1);
    expect(
      await db(app).item.count({ where: { storeId, name: 'Concurrent Milk', deleted: false } }),
    ).toBe(1);
  });

  it('prunes processed commands older than 7 days on an idempotent request', async () => {
    const expiredKey = 'expired-command-key';
    await db(app).processedCommand.create({
      data: {
        userId: 'test-user-id',
        key: expiredKey,
        statusCode: 200,
        responseJson: JSON.stringify({ success: true }),
        createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
      },
    });

    // The lazy prune is throttled per process; reset the window so this request
    // is guaranteed to schedule it.
    (app.get(IdempotencyService) as unknown as { lastPruneAt: number }).lastPruneAt = 0;

    const key = 'cmd-after-prune';
    await agent(app)
      .post('/lists/items/add')
      .set('Idempotency-Key', key)
      .send({ listId, name: 'Prune Milk', sectionId })
      .expect(201);

    await vi.waitFor(async () => {
      expect(
        await db(app).processedCommand.count({
          where: { userId: 'test-user-id', key: expiredKey },
        }),
      ).toBe(0);
    });

    // Fresh rows (the request just persisted above) are retained.
    expect(
      await db(app).processedCommand.count({ where: { userId: 'test-user-id', key } }),
    ).toBe(1);
  });
});
