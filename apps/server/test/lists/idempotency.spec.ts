/**
 * Behaviour 1.2 — Idempotency-Key replay on the four offline mutation routes.
 *
 * Covers:
 *   1. POST   /lists/:listId/items          replays the exact 201 response.
 *   2. PATCH  /lists/:listId/items/:itemId  replays the exact 200 response.
 *   3. DELETE /lists/:listId/items/:itemId  replays the exact 200 response.
 *   4. PATCH  /items/:itemId                replays the exact 200 response.
 *   5. A 4xx failure is never cached; retrying the key after the request becomes
 *      valid executes again and succeeds.
 *   6. Keys are scoped per user — a second member reusing the same key executes.
 *   7. Concurrent duplicate delivery does not duplicate rows.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { INestApplication } from '@nestjs/common';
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
    .post(`/lists/${listId}/items`)
    .send({ name, sectionId })
    .expect(201);
  return { listItemId: res.body.id, itemId: res.body.itemId };
}

describe('Idempotency-Key replay', () => {
  it('replays the exact 201 for POST /lists/:listId/items without duplicating rows', async () => {
    const key = 'cmd-add-milk';
    const payload = { name: 'Milk', sectionId, quantity: 2 };

    const first = await agent(app)
      .post(`/lists/${listId}/items`)
      .set('Idempotency-Key', key)
      .send(payload)
      .expect(201);

    const second = await agent(app)
      .post(`/lists/${listId}/items`)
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

  it('replays the exact 200 for PATCH /lists/:listId/items/:itemId', async () => {
    const { listItemId } = await addItem();
    const key = 'cmd-toggle-milk';

    const first = await agent(app)
      .patch(`/lists/${listId}/items/${listItemId}`)
      .set('Idempotency-Key', key)
      .send({ isChecked: true })
      .expect(200);

    const second = await agent(app)
      .patch(`/lists/${listId}/items/${listItemId}`)
      .set('Idempotency-Key', key)
      .send({ isChecked: true })
      .expect(200);

    expect(second.body).toEqual(first.body);

    // A different key executes again and mutates state.
    await agent(app)
      .patch(`/lists/${listId}/items/${listItemId}`)
      .set('Idempotency-Key', 'cmd-toggle-milk-2')
      .send({ quantity: 4 })
      .expect(200);

    const row = await db(app).listItem.findUnique({ where: { id: listItemId } });
    expect(row!.isChecked).toBe(true);
    expect(row!.quantity).toBe(4);
  });

  it('replays the exact 200 for DELETE /lists/:listId/items/:itemId', async () => {
    const { listItemId } = await addItem('Bread');
    const key = 'cmd-remove-bread';

    const first = await agent(app)
      .delete(`/lists/${listId}/items/${listItemId}`)
      .set('Idempotency-Key', key)
      .expect(200);

    const second = await agent(app)
      .delete(`/lists/${listId}/items/${listItemId}`)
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
      .post(`/lists/${listId}/items`)
      .set('Idempotency-Key', key)
      .send({ name: 'Oat Milk' })
      .expect(400);
    expect(failed.body.code).toBe('NEEDS_SECTION');

    const succeeded = await agent(app)
      .post(`/lists/${listId}/items`)
      .set('Idempotency-Key', key)
      .send({ name: 'Oat Milk', sectionId })
      .expect(201);
    expect(succeeded.body.item.name).toBe('Oat Milk');

    expect(
      await db(app).processedCommand.count({ where: { userId: 'test-user-id', key } }),
    ).toBe(1);
  });

  it('scopes keys per user: a second member reusing the same key executes', async () => {
    const key = 'shared-command-key';

    const mine = await agent(app)
      .post(`/lists/${listId}/items`)
      .set('Idempotency-Key', key)
      .send({ name: 'Milk', sectionId })
      .expect(201);

    const theirs = await agentAs(app, {
      userId: TEST_USER_ID_2,
      email: 'test2@grocerun.test',
    })
      .post(`/lists/${listId}/items`)
      .set('Idempotency-Key', key)
      .send({ name: 'Eggs', sectionId })
      .expect(201);

    expect(theirs.body.id).not.toBe(mine.body.id);
    expect(await db(app).listItem.count({ where: { listId } })).toBe(2);
    expect(
      await db(app).processedCommand.count({ where: { key } }),
    ).toBe(2);
  });

  it('handles concurrent duplicate delivery without duplicating rows', async () => {
    const key = 'cmd-concurrent-add';
    const payload = { name: 'Concurrent Milk', sectionId };

    const [a, b] = await Promise.all([
      agent(app)
        .post(`/lists/${listId}/items`)
        .set('Idempotency-Key', key)
        .send(payload),
      agent(app)
        .post(`/lists/${listId}/items`)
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
});
