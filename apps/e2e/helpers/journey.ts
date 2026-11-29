/**
 * Journey helpers shared by the Playwright specs.
 *
 * Fixtures are always created through the real REST API (no direct DB writes
 * beyond the seed), and every setup request uses `apiFetch()` so stale
 * keep-alive sockets can never corrupt fixture setup.
 */
import type { Page } from '@playwright/test';
import { apiFetch } from './api';

export const API_BASE = 'http://localhost:3001/api/v1';

export function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

export interface ServerListItem {
  id: string;
  isChecked: boolean;
  quantity: number;
  unit: string | null;
  purchasedQuantity: number | null;
  item: { id: string; name: string };
}

export interface ServerListDetail {
  id: string;
  name: string;
  status: string;
  store: { id: string; name: string };
  items: ServerListItem[];
}

async function readJson<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) {
    throw new Error(`${what} failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as T;
}

export async function createListViaApi(
  token: string,
  storeId: string,
  name = `pw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
): Promise<string> {
  const res = await apiFetch(`${API_BASE}/lists`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ storeId, name }),
  });
  const list = await readJson<{ id: string }>(res, 'Create list');
  return list.id;
}

export async function addListItemViaApi(
  token: string,
  listId: string,
  name: string,
  sectionId?: string,
): Promise<ServerListItem> {
  const res = await apiFetch(`${API_BASE}/lists/items/add`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ listId, name, ...(sectionId ? { sectionId } : {}) }),
  });
  const body = await readJson<{ id: string; isChecked: boolean; quantity: number; unit: string | null; purchasedQuantity: number | null; item: { id: string; name: string } }>(
    res,
    `Add item "${name}"`,
  );
  return {
    id: body.id,
    isChecked: body.isChecked,
    quantity: body.quantity,
    unit: body.unit,
    purchasedQuantity: body.purchasedQuantity,
    item: body.item,
  };
}

export async function startShoppingViaApi(token: string, listId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/lists/${listId}/start-shopping`, {
    method: 'POST',
    headers: authHeaders(token),
    body: '{}',
  });
  await readJson<unknown>(res, 'Start shopping');
}

export async function completeListViaApi(token: string, listId: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/lists/${listId}/complete`, {
    method: 'POST',
    headers: authHeaders(token),
    body: '{}',
  });
  await readJson<unknown>(res, 'Complete list');
}

export async function getListViaApi(token: string, listId: string): Promise<ServerListDetail> {
  const res = await apiFetch(`${API_BASE}/lists/${listId}`, {
    headers: authHeaders(token),
  });
  return readJson<ServerListDetail>(res, 'Get list');
}

export async function removeMemberViaApi(
  token: string,
  householdId: string,
  memberUserId: string,
): Promise<void> {
  const res = await apiFetch(
    `${API_BASE}/households/${householdId}/members/${memberUserId}`,
    { method: 'DELETE', headers: authHeaders(token) },
  );
  await readJson<unknown>(res, 'Remove household member');
}

/**
 * Register the built service worker (the production offline app shell).
 *
 * `registerAppServiceWorker()` deliberately defers registration in test mode
 * so an OIDC-callback reload can never race the SW (behaviour 5.1 owns that
 * decision in unit tests). The offline journeys must still prove that the
 * emitted `sw.js` shell boots the app with no network, so they register the
 * built artifact directly before pulling the plug.
 */
export async function enableOfflineAppShell(page: Page): Promise<void> {
  await page.goto('/login');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
}
