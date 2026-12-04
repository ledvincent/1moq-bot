// The app on a fresh, migrated test database with a clock the test moves, and the browser steps
// of the owner's sign-in (MOQ-4 design D11). For the access module's integration tests.
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { inject } from 'vitest';
import { createSetupLink } from '../../src/access/setup-links.ts';
import { SESSION_COOKIE } from '../../src/access/sessions.ts';
import { createDatabase, type Database } from '../../src/platform/db/client.ts';
import { runMigrations } from '../../src/platform/db/migrate.ts';
import { buildApp } from '../../src/platform/http/app.ts';
import type { SoftAuthenticator } from './soft-authenticator.ts';
import { createTestDatabase, type TestDatabase } from './test-db.ts';

export const PUBLIC_URL = 'http://localhost:3000';

export const HOUR = 60 * 60_000;
export const DAY = 24 * HOUR;

export interface Testbed {
  app: FastifyInstance;
  database: Database;
  // The time the app sees; move it with advance().
  now(): Date;
  advance(ms: number): void;
  // Stops the app and starts it again with another session length (a restart with a new setting).
  restart(sessionDays: number): Promise<void>;
  close(): Promise<void>;
}

export async function createTestbed(sessionDays = 30): Promise<Testbed> {
  const testDb: TestDatabase = await createTestDatabase();
  const database = createDatabase(testDb.url);
  await runMigrations(database.db);
  let current = new Date('2026-11-02T09:00:00Z');
  const now = () => current;
  const build = (days: number) =>
    buildApp({
      pool: database.pool,
      webDir: inject('webDir'),
      logger: false,
      publicUrl: PUBLIC_URL,
      sessionDays: days,
      now,
    });
  const testbed: Testbed = {
    app: await build(sessionDays),
    database,
    now,
    advance(ms) {
      current = new Date(current.getTime() + ms);
    },
    async restart(days) {
      await testbed.app.close();
      testbed.app = await build(days);
    },
    async close() {
      await testbed.app.close();
      await database.pool.end();
      await testDb.drop();
    },
  };
  return testbed;
}

/** The session secret a response sets, if any. */
export function sessionCookieOf(response: LightMyRequestResponse): string | undefined {
  const cookie = response.cookies.find((entry) => entry.name === SESSION_COOKIE);
  return cookie?.value || undefined;
}

/** A POST from the tool's own page: JSON body, the tool's Origin, the session cookie if given. */
export function post(
  app: FastifyInstance,
  url: string,
  body: unknown,
  options: { session?: string; origin?: string | null } = {},
) {
  const headers: Record<string, string> = {};
  const origin = options.origin === undefined ? PUBLIC_URL : options.origin;
  if (origin !== null) headers.origin = origin;
  return app.inject({
    method: 'POST',
    url,
    headers,
    payload: body as Record<string, unknown>,
    cookies: options.session ? { [SESSION_COOKIE]: options.session } : {},
  });
}

/** A GET with the session cookie if given. */
export function get(app: FastifyInstance, url: string, session?: string) {
  return app.inject({
    method: 'GET',
    url,
    cookies: session ? { [SESSION_COOKIE]: session } : {},
  });
}

/** Creates a setup link as the server command does, and returns its secret (the fragment). */
export async function newSetupToken(testbed: Testbed, displayName?: string): Promise<string> {
  const link = await createSetupLink(testbed.database.db, {
    publicUrl: PUBLIC_URL,
    now: testbed.now(),
    displayName,
  });
  return new URL(link.url).hash.slice(1);
}

/** The setup page's two steps with this passkey: the verify response. */
export async function enrolWith(testbed: Testbed, token: string, passkey: SoftAuthenticator) {
  const options = await post(testbed.app, '/api/access/setup/options', { token });
  if (options.statusCode !== 200) return options;
  const response = passkey.register(options.json());
  return post(testbed.app, '/api/access/setup/verify', { token, response });
}

/** The sign-in page's two steps with this passkey: the verify response. */
export async function signInWith(testbed: Testbed, passkey: SoftAuthenticator) {
  const options = await post(testbed.app, '/api/access/sign-in/options', {});
  const response = passkey.authenticate(options.json());
  return post(testbed.app, '/api/access/sign-in/verify', { response });
}

/** Enrols a passkey through a new setup link and returns the session it starts. */
export async function enrolled(testbed: Testbed, passkey: SoftAuthenticator): Promise<string> {
  const verify = await enrolWith(testbed, await newSetupToken(testbed), passkey);
  const session = sessionCookieOf(verify);
  if (verify.statusCode !== 200 || !session) {
    throw new Error(`enrolment failed: ${verify.statusCode} ${verify.body}`);
  }
  return session;
}

type AccessTable = 'app_user' | 'passkey_credential' | 'user_session' | 'setup_link';

/** Row counts of the access tables. */
export async function accessRows(testbed: Testbed): Promise<Record<AccessTable, number>> {
  const counts = { app_user: 0, passkey_credential: 0, user_session: 0, setup_link: 0 };
  for (const table of Object.keys(counts) as AccessTable[]) {
    const result = await testbed.database.pool.query<{ n: string }>(
      `select count(*) as n from ${table}`,
    );
    counts[table] = Number(result.rows[0]?.n);
  }
  return counts;
}
