/**
 * Behaviour 1.5 — machine-readable error codes on 403/404/409 (and 400) responses.
 *
 * Covers:
 *   1. HOUSEHOLD_ACCESS_REVOKED (403) on non-member list mutations.
 *   2. ITEM_NOT_FOUND (404) on PATCH /items/:itemId.
 *   3. LIST_ITEM_NOT_FOUND (404) on toggle/quantity/remove of an unknown list item.
 *   4. LIST_COMPLETED (400) on add/toggle/quantity/remove against a completed list.
 *   5. LIST_ITEM_EXISTS (409) on a duplicate add without idempotentMerge.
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
    .send({ name: 'Error Code Store', householdId })
    .expect(201);
  storeId = storeRes.body.id;

  const sectionRes = await agent(app)
    .post('/sections')
    .send({ name: 'Aisle 2', storeId })
    .expect(201);
  sectionId = sectionRes.body.id;

  const listRes = await agent(app)
    .post('/lists')
    .send({ storeId, name: 'Error Code List' })
    .expect(201);
  listId = listRes.body.id;
});

async function addItem(name = 'Cheese'): Promise<string> {
  const res = await agent(app)
    .post(`/lists/${listId}/items`)
    .send({ name, sectionId })
    .expect(201);
  return res.body.id;
}

async function seedNonMember(): Promise<{ userId: string; email: string }> {
  const identity = { userId: 'error-outsider', email: 'error-outsider@grocerun.test' };
  await db(app).user.upsert({
    where: { id: identity.userId },
    update: {},
    create: { id: identity.userId, email: identity.email, name: 'Error Outsider' },
  });
  return identity;
}

async function completeList(): Promise<void> {
  await agent(app).post(`/lists/${listId}/complete`).expect(201);
}

describe('HOUSEHOLD_ACCESS_REVOKED (403)', () => {
  it('returns the code for a non-member mutating a list item', async () => {
    const listItemId = await addItem();
    const outsider = await seedNonMember();

    const toggle = await agentAs(app, outsider)
      .patch(`/lists/${listId}/items/${listItemId}`)
      .send({ isChecked: true })
      .expect(403);
    expect(toggle.body.code).toBe('HOUSEHOLD_ACCESS_REVOKED');

    const remove = await agentAs(app, outsider)
      .delete(`/lists/${listId}/items/${listItemId}`)
      .expect(403);
    expect(remove.body.code).toBe('HOUSEHOLD_ACCESS_REVOKED');
  });
});

describe('ITEM_NOT_FOUND (404)', () => {
  it('returns the code when patching a missing catalog item', async () => {
    const res = await agent(app)
      .patch('/items/does-not-exist')
      .send({ name: 'Ghost' })
      .expect(404);

    expect(res.body.code).toBe('ITEM_NOT_FOUND');
  });
});

describe('LIST_ITEM_NOT_FOUND (404)', () => {
  it('returns the code for toggle, quantity, and delete on an unknown list item', async () => {
    const toggle = await agent(app)
      .patch(`/lists/${listId}/items/does-not-exist`)
      .send({ isChecked: true })
      .expect(404);
    expect(toggle.body.code).toBe('LIST_ITEM_NOT_FOUND');

    const quantity = await agent(app)
      .patch('/lists/items/quantity')
      .send({ listItemId: 'does-not-exist', quantity: 2 })
      .expect(404);
    expect(quantity.body.code).toBe('LIST_ITEM_NOT_FOUND');

    const remove = await agent(app)
      .delete(`/lists/${listId}/items/does-not-exist`)
      .expect(404);
    expect(remove.body.code).toBe('LIST_ITEM_NOT_FOUND');
  });
});

describe('LIST_COMPLETED (400)', () => {
  it('returns the code for add, toggle, quantity, and delete on a completed list', async () => {
    const listItemId = await addItem('Frozen Peas');
    await completeList();

    const add = await agent(app)
      .post(`/lists/${listId}/items`)
      .send({ name: 'After Complete', sectionId })
      .expect(400);
    expect(add.body.code).toBe('LIST_COMPLETED');

    const toggle = await agent(app)
      .patch(`/lists/${listId}/items/${listItemId}`)
      .send({ isChecked: true })
      .expect(400);
    expect(toggle.body.code).toBe('LIST_COMPLETED');

    const quantity = await agent(app)
      .patch('/lists/items/quantity')
      .send({ listItemId, quantity: 5 })
      .expect(400);
    expect(quantity.body.code).toBe('LIST_COMPLETED');

    const remove = await agent(app)
      .delete(`/lists/${listId}/items/${listItemId}`)
      .expect(400);
    expect(remove.body.code).toBe('LIST_COMPLETED');
  });
});

describe('LIST_ITEM_EXISTS (409)', () => {
  it('returns the code when adding an already-active item without idempotentMerge', async () => {
    await addItem('Duplicate Item');

    const res = await agent(app)
      .post(`/lists/${listId}/items`)
      .send({ name: 'Duplicate Item', sectionId })
      .expect(409);

    expect(res.body.code).toBe('LIST_ITEM_EXISTS');
  });
});
