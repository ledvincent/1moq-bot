import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE, startSession } from '../../access/sessions.ts';
import { createSetupLink } from '../../access/setup-links.ts';
import { createTestDatabase, type TestDatabase } from '../../../tests/helpers/test-db.ts';
import { createDatabase, type Database } from '../db/client.ts';
import { runMigrations } from '../db/migrate.ts';
import { appUser } from '../db/schema.ts';
import { buildApp } from './app.ts';

const INDEX = '<!doctype html><title>test app</title><div id="root"></div>';
const PUBLIC_URL = 'http://localhost:3000';

let webDir: string;
let app: FastifyInstance;
let testDb: TestDatabase;
let database: Database;
// Every page is behind sign-in since MOQ-4: these requests come from the signed-in owner.
let session: string;

beforeAll(async () => {
  webDir = mkdtempSync(path.join(tmpdir(), 'moq-web-'));
  writeFileSync(path.join(webDir, 'index.html'), INDEX);
  mkdirSync(path.join(webDir, 'assets'));
  writeFileSync(path.join(webDir, 'assets', 'app.js'), 'console.log(1)');
  testDb = await createTestDatabase();
  database = createDatabase(testDb.url);
  await runMigrations(database.db);
  await createSetupLink(database.db, { publicUrl: PUBLIC_URL, now: new Date() });
  const [owner] = await database.db.select().from(appUser);
  session = (await startSession(database.db, owner!.id, new Date(), 30)).secret;
  app = await buildApp({
    pool: database.pool,
    webDir,
    logger: false,
    publicUrl: PUBLIC_URL,
    sessionDays: 30,
  });
});

afterAll(async () => {
  await app.close();
  await database.pool.end();
  await testDb.drop();
  rmSync(webDir, { recursive: true, force: true });
});

async function expectApp(url: string, method: 'GET' | 'HEAD' = 'GET') {
  const response = await app.inject({ method, url, cookies: { [SESSION_COOKIE]: session } });
  expect(response.statusCode, url).toBe(200);
  expect(response.headers['content-type'], url).toContain('text/html');
  if (method === 'GET') expect(response.body, url).toBe(INDEX);
}

async function expectPlain404(url: string, method: 'GET' | 'POST' | 'PUT' = 'GET') {
  const response = await app.inject({
    method,
    url,
    cookies: { [SESSION_COOKIE]: session },
    headers: { origin: PUBLIC_URL },
  });
  expect(response.statusCode, `${method} ${url}`).toBe(404);
  expect(response.headers['content-type'], url).toContain('application/json');
  expect(response.body, url).not.toContain('<div id="root">');
}

describe('page addresses', () => {
  it('Reload keeps the page: each page address and a lead page answer index.html', async () => {
    for (const url of [
      '/',
      '/find',
      '/review',
      '/leads',
      '/leads/',
      '/leads/lead-01',
      '/emails',
      '/templates',
      '/results',
      '/settings?x=1',
    ]) {
      await expectApp(url);
    }
  });

  it('answers HEAD on a page address with the app', async () => {
    await expectApp('/leads', 'HEAD');
  });

  it('Unknown address shows Page not found: an unknown page address answers index.html', async () => {
    await expectApp('/no-such-page');
    await expectApp('/apix');
    await expectApp('/unsubscribe');
  });

  it('Unknown API or unsubscribe address gets a plain 404, and GET /health answers as before', async () => {
    await expectPlain404('/api');
    await expectPlain404('/api/nope');
    await expectPlain404('/api/nope', 'POST');
    await expectPlain404('/u');
    await expectPlain404('/u/nope');
    await expectPlain404('/u/nope?x=1');
    await expectPlain404('/leads', 'POST');
    await expectPlain404('/settings', 'PUT');

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: 'ok' });
  });

  it('still serves static files', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('console.log(1)');
  });
});
