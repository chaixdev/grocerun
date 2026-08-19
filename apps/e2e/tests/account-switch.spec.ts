/**
 * Account-scoped RxDB isolation (GROCERUN-62).
 *
 * Proves account A's cached data never renders for account B in the same
 * browser profile: A signs in and loads a private store, then B signs in in
 * the same tab (same IndexedDB profile) and must not see A's private store —
 * neither from A's cached database nor after B's own sync converges.
 */
import { test, expect } from '@playwright/test';
import { seedPlaywrightFixtures } from '../helpers/test-auth';

const API_BASE = 'http://localhost:3001/api/v1';

test.describe('Account-scoped RxDB', () => {
  test('account A data never renders for account B in one profile', async ({ page }) => {
    const auth = await seedPlaywrightFixtures('http://localhost:3001');
    const tokenA = auth.token;
    const tokenB = auth.secondUser.token;

    // Create an A-only household + store that B is NOT a member of.
    const aPrivateStoreName = `A-Private-Store-${Date.now()}`;
    const headers = { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' };
    const hhRes = await fetch(`${API_BASE}/households`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: `A-Private-Household-${Date.now()}` }),
    });
    if (!hhRes.ok) throw new Error(`Create private household failed: ${hhRes.status}`);
    const { id: privateHouseholdId } = await hhRes.json();
    const storeRes = await fetch(`${API_BASE}/stores`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: aPrivateStoreName, householdId: privateHouseholdId }),
    });
    if (!storeRes.ok) throw new Error(`Create private store failed: ${storeRes.status}`);

    const setTestToken = (token: string) =>
      page.evaluate((t) => sessionStorage.setItem('__grocerun_test_token__', t), token);

    // Establish origin (no auth required on /login), then sign in as A.
    await page.goto('/login');
    await setTestToken(tokenA);
    await page.goto('/stores');
    await expect(page.getByText(aPrivateStoreName)).toBeVisible({ timeout: 15000 });

    // Switch to B in the same tab — same browser profile / IndexedDB.
    await setTestToken(tokenB);
    await page.reload();

    // A's private store must never render for B — not from A's cached DB, and
    // not after B's own sync converges.
    await expect(page.getByText(aPrivateStoreName)).toHaveCount(0);
    await expect(page.getByText('Playwright Test Store')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(aPrivateStoreName)).toHaveCount(0);
  });
});
