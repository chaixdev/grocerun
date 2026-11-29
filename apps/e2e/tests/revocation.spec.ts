/**
 * Household revocation & account isolation journeys (AC-009).
 *
 * Revocation is durable: a removed member's queued offline edit is dropped on
 * reconnect (the server refuses it), the revoked household disappears from the
 * member's cached UI, and the revoked household's server data is untouched.
 *
 * Account switching is isolated: each account owns its own persisted query
 * cache and command outbox, so signing in as another user can neither render
 * nor replay the previous account's local work.
 */
import { test, expect } from '@playwright/test';
import { seedPlaywrightFixtures, type TestAuth } from '../helpers/test-auth';
import {
  addListItemViaApi,
  createListViaApi,
  enableOfflineAppShell,
  getListViaApi,
  removeMemberViaApi,
  startShoppingViaApi,
} from '../helpers/journey';

let auth: TestAuth;

test.beforeEach(async () => {
  auth = await seedPlaywrightFixtures('http://localhost:3001');
});

test('a revoked member loses the household and their queued edit is dropped', async ({ browser }) => {
  const listId = await createListViaApi(auth.token, auth.storeId);
  await addListItemViaApi(auth.token, listId, 'Milk', auth.sectionId);
  await startShoppingViaApi(auth.token, listId);

  const memberContext = await browser.newContext();
  try {
    // This member signs in once; the token must survive the whole journey.
    await memberContext.addInitScript((token: string) => {
      sessionStorage.setItem('__grocerun_test_token__', token);
    }, auth.secondUser.token);

    const memberPage = await memberContext.newPage();
    await memberPage.goto(`/lists/${listId}`);
    await expect(memberPage.getByRole('button', { name: 'Finish (0/1)' }))
      .toBeVisible({ timeout: 15000 });

    // Member queues an edit while offline.
    await memberContext.setOffline(true);
    await memberPage.getByTestId('list-item-row-milk').click();
    await expect(memberPage.getByTestId('pending-sync-pill'))
      .toHaveText('1 change pending', { timeout: 10000 });

    // Household owner revokes the membership while the edit is still queued.
    await removeMemberViaApi(auth.token, auth.householdId, auth.secondUser.userId);

    // Reconnect: the queued edit is permanently rejected, explained, and dropped.
    await memberContext.setOffline(false);
    await expect(memberPage.getByTestId('outbox-rejection-toast'))
      .toHaveText('You no longer have access to that household.', { timeout: 25000 });
    await expect(memberPage.getByTestId('pending-sync-pill'))
      .toHaveCount(0, { timeout: 20000 });

    // The revoked household's cached data can no longer be rendered.
    await memberPage.goto('/stores');
    await expect(memberPage.getByRole('heading', { name: 'Stores' }))
      .toBeVisible({ timeout: 15000 });
    await expect(memberPage.getByText('Playwright Test Store')).toHaveCount(0, { timeout: 15000 });

    // Revoked edits never touched the household's server data.
    const serverList = await getListViaApi(auth.token, listId);
    expect(serverList.items.find((item) => item.item.name === 'Milk')?.isChecked).toBe(false);
  } finally {
    await memberContext.close();
  }
});

test('switching accounts neither renders nor replays the previous account outbox', async ({ page, context }) => {
  const listId = await createListViaApi(auth.token, auth.storeId);
  await addListItemViaApi(auth.token, listId, 'Milk', auth.sectionId);
  await startShoppingViaApi(auth.token, listId);

  // Establish the origin, then sign in as A. The token is set through
  // sessionStorage (not an init script) because this journey switches accounts
  // later; a persistent init script would overwrite the B token on reload.
  await page.goto('/login');
  await page.evaluate((token: string) => {
    sessionStorage.setItem('__grocerun_test_token__', token);
  }, auth.token);

  await enableOfflineAppShell(page);
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole('button', { name: 'Finish (0/1)' }))
    .toBeVisible({ timeout: 15000 });

  // Account A queues an unsynced edit and reloads offline so the queue is
  // proven durable before the account changes.
  await context.setOffline(true);
  await page.getByTestId('list-item-row-milk').click();
  await expect(page.getByTestId('pending-sync-pill'))
    .toHaveText('1 change pending', { timeout: 10000 });

  await page.reload();
  await expect(page.getByTestId('list-item-row-milk')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('pending-sync-pill'))
    .toHaveText('1 change pending', { timeout: 20000 });

  // Switch to account B while still offline, then reload again.
  await page.evaluate((token: string) => {
    sessionStorage.setItem('__grocerun_test_token__', token);
  }, auth.secondUser.token);
  await page.reload();

  // Reconnect as B: A's queued command must never be replayed.
  await context.setOffline(false);
  await page.goto(`/lists/${listId}`);

  // B is a member of the same household, so the list renders — but from B's
  // own cache/outbox, with none of A's optimistic state or queued edits.
  await expect(page.getByTestId('list-item-row-milk')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('pending-sync-pill')).toHaveCount(0);
  await expect(page.getByTestId('list-item-row-milk').getByRole('checkbox'))
    .not.toBeChecked({ timeout: 10000 });

  const serverList = await getListViaApi(auth.token, listId);
  expect(serverList.items.find((item) => item.item.name === 'Milk')?.isChecked).toBe(false);
});
