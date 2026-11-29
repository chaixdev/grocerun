/**
 * Offline outbox journeys (AC-001, AC-002, AC-004, AC-007).
 *
 * These run against the production build served by `vite preview` so the
 * service worker app shell is the real emitted artifact. Queued edits are
 * verified in the browser (optimistic state + pending pill), across a full
 * offline reload (persisted outbox + persisted TanStack Query cache), and
 * against server truth after reconnect.
 */
import { test, expect } from '@playwright/test';
import { seedPlaywrightFixtures, type TestAuth } from '../helpers/test-auth';
import {
  addListItemViaApi,
  completeListViaApi,
  createListViaApi,
  enableOfflineAppShell,
  getListViaApi,
  startShoppingViaApi,
} from '../helpers/journey';

let auth: TestAuth;

test.beforeEach(async ({ page }) => {
  auth = await seedPlaywrightFixtures('http://localhost:3001');
  await page.addInitScript((token: string) => {
    sessionStorage.setItem('__grocerun_test_token__', token);
  }, auth.token);
});

test('queues offline edits, survives an offline reload, and converges on reconnect', async ({ page, context }) => {
  const listId = await createListViaApi(auth.token, auth.storeId);
  await addListItemViaApi(auth.token, listId, 'Milk', auth.sectionId);
  await addListItemViaApi(auth.token, listId, 'Bread', auth.sectionId);
  await startShoppingViaApi(auth.token, listId);

  await enableOfflineAppShell(page);
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole('button', { name: 'Finish (0/2)' }))
    .toBeVisible({ timeout: 15000 });

  const pendingPill = page.getByTestId('pending-sync-pill');

  await context.setOffline(true);
  await page.getByTestId('list-item-row-milk').click();
  await expect(page.getByTestId('list-item-row-milk').getByRole('checkbox'))
    .toBeChecked({ timeout: 5000 });
  await expect(pendingPill).toHaveText('1 change pending', { timeout: 10000 });

  await page.getByTestId('list-item-row-bread').click();
  await expect(page.getByTestId('list-item-row-bread').getByRole('checkbox'))
    .toBeChecked({ timeout: 5000 });
  await expect(pendingPill).toHaveText('2 changes pending', { timeout: 10000 });
  await expect(page.getByRole('button', { name: 'Finish (2/2)' }))
    .toBeVisible({ timeout: 5000 });

  // Full offline cold reload: the service worker shell boots the app and both
  // the persisted command outbox and the persisted query cache are rehydrated.
  await page.reload();
  await expect(page.getByTestId('list-item-row-milk')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('list-item-row-milk').getByRole('checkbox'))
    .toBeChecked({ timeout: 10000 });
  await expect(pendingPill).toHaveText('2 changes pending', { timeout: 10000 });
  await expect(page.getByRole('button', { name: 'Finish (2/2)' }))
    .toBeVisible({ timeout: 5000 });

  // Reconnect: the queue drains and the pending indicator clears.
  await context.setOffline(false);
  await expect(pendingPill).toHaveCount(0, { timeout: 25000 });

  const serverList = await getListViaApi(auth.token, listId);
  expect(serverList.items.map((item) => item.isChecked)).toEqual([true, true]);

  // Server truth survives a reload once the queue has drained.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Finish (2/2)' }))
    .toBeVisible({ timeout: 20000 });
  await expect(pendingPill).toHaveCount(0);
});

test('queues an offline add that survives reload and replays to the server', async ({ page, context }) => {
  const listId = await createListViaApi(auth.token, auth.storeId);
  await addListItemViaApi(auth.token, listId, 'Milk', auth.sectionId);
  await startShoppingViaApi(auth.token, listId);

  await enableOfflineAppShell(page);
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole('button', { name: 'Finish (0/1)' }))
    .toBeVisible({ timeout: 15000 });

  const pendingPill = page.getByTestId('pending-sync-pill');

  await context.setOffline(true);
  await page.getByTestId('add-item-input').fill('Oat Milk');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByTestId('section-selection-dialog')).toBeVisible({ timeout: 10000 });
  await page.getByTestId('section-select').click();
  await page.getByRole('option', { name: 'Playwright Test Section' }).click();
  await page.getByTestId('save-and-add-button').click();

  await expect(page.getByTestId('list-item-row-oat-milk')).toBeVisible({ timeout: 10000 });
  await expect(pendingPill).toHaveText('1 change pending', { timeout: 10000 });

  await page.reload();
  await expect(page.getByTestId('list-item-row-oat-milk')).toBeVisible({ timeout: 20000 });
  await expect(pendingPill).toHaveText('1 change pending', { timeout: 10000 });

  await context.setOffline(false);
  await expect(pendingPill).toHaveCount(0, { timeout: 25000 });

  const serverList = await getListViaApi(auth.token, listId);
  expect(serverList.items.map((item) => item.item.name)).toContain('Oat Milk');
});

test('permanently rejected queued edit shows a toast and reconciles to server truth', async ({ page, context }) => {
  const listId = await createListViaApi(auth.token, auth.storeId);
  await addListItemViaApi(auth.token, listId, 'Milk', auth.sectionId);
  await addListItemViaApi(auth.token, listId, 'Bread', auth.sectionId);
  await startShoppingViaApi(auth.token, listId);

  await enableOfflineAppShell(page);
  await page.goto(`/lists/${listId}`);
  await expect(page.getByRole('button', { name: 'Finish (0/2)' }))
    .toBeVisible({ timeout: 15000 });

  const pendingPill = page.getByTestId('pending-sync-pill');

  await context.setOffline(true);
  await page.getByTestId('list-item-row-milk').click();
  await expect(pendingPill).toHaveText('1 change pending', { timeout: 10000 });

  // The other household member finishes the trip while this tab is offline.
  await completeListViaApi(auth.secondUser.token, listId);

  await context.setOffline(false);

  // The rejected command is dropped, explained, and does not block the queue.
  await expect(page.getByTestId('outbox-rejection-toast')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('outbox-rejection-toast'))
    .toHaveText('That list was completed, so the change could not be applied.');
  await expect(pendingPill).toHaveCount(0, { timeout: 20000 });

  // Server truth: the list is completed and the rejected toggle was not applied.
  const serverList = await getListViaApi(auth.token, listId);
  expect(serverList.status).toBe('COMPLETED');
  expect(serverList.items.find((item) => item.item.name === 'Milk')?.isChecked).toBe(false);

  // UI reconciles to the server's completed list (read-only, unchecked row).
  await expect(page.getByTestId('list-item-row-milk').getByRole('checkbox'))
    .not.toBeChecked({ timeout: 20000 });
});
