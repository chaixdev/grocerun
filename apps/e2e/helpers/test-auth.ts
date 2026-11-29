/**
 * Playwright test auth helpers.
 *
 * Generates JWTs compatible with the server's AuthGuard test bypass
 * (NODE_ENV=test + TEST_SECRET signing) and seeds test fixtures via API.
 *
 * Two sources of flakiness are avoided here:
 * - The domain reset + test-user upsert run as ONE `prisma db execute`
 *   invocation instead of a dozen sequential subprocess spawns, which keeps
 *   the seeding window short and deterministic.
 * - Every seeding request goes through `apiFetch()` (`Connection: close`) so
 *   no request can land on a keep-alive socket the server already timed out.
 */
import * as jwt from 'jsonwebtoken';
import { execFileSync } from 'child_process';
import * as path from 'path';
import { apiFetch } from './api';

const TEST_SECRET = 'grocerun-test-secret-do-not-use-in-production';
const TEST_DATABASE_URL = 'file:./test.db';

interface PlaywrightTestUser {
  userId: string;
  email: string;
  name: string;
}

const PRIMARY_TEST_USER: PlaywrightTestUser = {
  userId: 'test-playwright-user',
  email: 'test@playwright.dev',
  name: 'Playwright Test User',
};

export const SECOND_TEST_USER: PlaywrightTestUser = {
  userId: 'test-playwright-user-2',
  email: 'test2@playwright.dev',
  name: 'Playwright Test User 2',
};

const serverDir = path.resolve(__dirname, '../../server');

export interface TestUserIdentity {
  token: string;
  userId: string;
}

export interface TestAuth {
  token: string;
  userId: string;
  householdId: string;
  storeId: string;
  sectionId: string;
  secondUser: TestUserIdentity;
}

export function makePlaywrightToken(user: PlaywrightTestUser = PRIMARY_TEST_USER): string {
  return jwt.sign(
    { sub: user.userId, email: user.email },
    TEST_SECRET,
    { expiresIn: '1h' },
  );
}

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'stderr' in error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    if (Buffer.isBuffer(stderr)) return stderr.toString();
    if (typeof stderr === 'string') return stderr;
  }
  return error instanceof Error ? error.message : String(error);
}

function executeSql(sql: string, operation: string): void {
  try {
    execFileSync('npx', ['prisma', 'db', 'execute', '--stdin'], {
      cwd: serverDir,
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      input: sql,
      stdio: 'pipe',
    });
  } catch (error: unknown) {
    console.error(`[seed] ${operation} FAILED: ${errorMessage(error)}`);
    throw error;
  }
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Reset all domain data and upsert the two fixed test users in a single SQLite
 * round-trip. Delete order respects FK constraints: children before parents,
 * and the implicit Prisma M2M junction (`_HouseholdToUser`) / `Invitation`
 * before their parent rows.
 */
function resetDatabase(): void {
  const sql = `
DELETE FROM ListItem;
DELETE FROM List;
DELETE FROM Item;
DELETE FROM Section;
DELETE FROM Store;
DELETE FROM Invitation;
DELETE FROM Account;
DELETE FROM Session;
DELETE FROM VerificationToken;
DELETE FROM ProcessedCommand;
DELETE FROM "_HouseholdToUser";
DELETE FROM Household;
DELETE FROM User;

INSERT INTO User (id, email, name)
VALUES
  (${sqlString(PRIMARY_TEST_USER.userId)}, ${sqlString(PRIMARY_TEST_USER.email)}, ${sqlString(PRIMARY_TEST_USER.name)}),
  (${sqlString(SECOND_TEST_USER.userId)}, ${sqlString(SECOND_TEST_USER.email)}, ${sqlString(SECOND_TEST_USER.name)});
`;
  executeSql(sql, 'resetDatabase');
}

function addUserToHousehold(householdId: string, userId: string): void {
  const sql = `
INSERT OR IGNORE INTO "_HouseholdToUser" ("A", "B")
VALUES (${sqlString(householdId)}, ${sqlString(userId)});
`;
  executeSql(sql, 'addUserToHousehold');
}

/**
 * Add an existing test user to a household (used by multi-context journeys).
 * Idempotent.
 */
export function addSecondUserToHousehold(householdId: string, userId: string): void {
  addUserToHousehold(householdId, userId);
}

/**
 * Seed test fixtures (users + household + store + section).
 * Idempotent — safe to call before each run.
 */
export async function seedPlaywrightFixtures(baseURL: string): Promise<TestAuth> {
  resetDatabase();

  const token = makePlaywrightToken();
  const secondToken = makePlaywrightToken(SECOND_TEST_USER);
  const authHeader = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  // 1. Create household via API
  const hhRes = await apiFetch(`${baseURL}/api/v1/households`, {
    method: 'POST',
    headers: authHeader,
    body: JSON.stringify({ name: 'Playwright Test Household' }),
  });
  if (!hhRes.ok) {
    const errBody = await hhRes.text();
    console.error(`[seed] Household creation FAILED: ${hhRes.status} ${errBody}`);
    throw new Error(`Failed to create household: ${hhRes.status}`);
  }
  const household: { id: string } = await hhRes.json();
  const householdId = household.id;

  // Prisma's implicit User ↔ Household relation is stored in _HouseholdToUser.
  addUserToHousehold(householdId, SECOND_TEST_USER.userId);

  // 2. Create store via API
  const storeRes = await apiFetch(`${baseURL}/api/v1/stores`, {
    method: 'POST',
    headers: authHeader,
    body: JSON.stringify({ name: 'Playwright Test Store', householdId }),
  });
  if (!storeRes.ok) {
    const errBody = await storeRes.text();
    console.error(`[seed] Store creation FAILED: ${storeRes.status} ${errBody}`);
    throw new Error(`Failed to create store: ${storeRes.status}`);
  }
  const store: { id: string } = await storeRes.json();
  const storeId = store.id;

  // 3. Create section via API
  const sectionRes = await apiFetch(`${baseURL}/api/v1/sections`, {
    method: 'POST',
    headers: authHeader,
    body: JSON.stringify({ name: 'Playwright Test Section', storeId }),
  });
  if (!sectionRes.ok) {
    const errBody = await sectionRes.text();
    console.error(`[seed] Section creation FAILED: ${sectionRes.status} ${errBody}`);
    throw new Error(`Failed to create section: ${sectionRes.status}`);
  }
  const section: { id: string } = await sectionRes.json();

  return {
    token,
    userId: PRIMARY_TEST_USER.userId,
    householdId,
    storeId,
    sectionId: section.id,
    secondUser: { token: secondToken, userId: SECOND_TEST_USER.userId },
  };
}
