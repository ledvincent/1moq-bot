import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestbed,
  enrolled,
  get,
  post,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';

let testbed: Testbed;
let session: string;

beforeAll(async () => {
  testbed = await createTestbed();
  session = await enrolled(testbed, new SoftAuthenticator());
});

afterAll(async () => {
  await testbed.close();
});

const pages = [
  '/',
  '/find',
  '/review',
  '/leads',
  '/leads/lead-01',
  '/settings?x=1',
  '/no-such-page',
];

describe('Sign-in required', () => {
  it('Signed-out visitor: every page request goes to the sign-in page, with no data', async () => {
    for (const url of pages) {
      for (const method of ['GET', 'HEAD'] as const) {
        const response = await testbed.app.inject({ method, url });
        expect(response.statusCode, `${method} ${url}`).toBe(303);
        expect(response.headers.location, url).toBe('/sign-in');
        expect(response.body, url).toBe('');
      }
    }
  });

  it('Signed-out visitor: following the redirect shows the sign-in page, the bare UI shell', async () => {
    const page = await get(testbed.app, '/sign-in');
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('<div id="root"></div>');
  });

  it('Signed-out API call refused: any /api/ route gets 401 with no data and no caching', async () => {
    const calls = [
      ['GET', '/api/access/session'],
      ['POST', '/api/access/sign-out'],
      ['GET', '/api/leads'],
      ['DELETE', '/api/leads/lead-01'],
      ['GET', '/api'],
    ] as const;
    for (const [method, url] of calls) {
      const response = await testbed.app.inject({
        method,
        url,
        headers: { origin: 'http://localhost:3000' },
      });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
      expect(response.json(), url).toEqual({ error: 'sign-in required' });
      expect(response.headers['cache-control'], url).toBe('no-store');
    }
  });

  it('Unsubscribe without sign-in: GET and POST under /u/ are neither sent to sign-in nor refused', async () => {
    for (const method of ['GET', 'POST'] as const) {
      // No Origin: the one-click unsubscribe POST comes from mail providers' servers.
      const response = await testbed.app.inject({ method, url: '/u/some-token' });
      expect([303, 401, 403], `${method} /u/some-token`).not.toContain(response.statusCode);
      expect(response.headers.location).toBeUndefined();
    }
  });

  it('Health check without sign-in: GET /health answers 200', async () => {
    const response = await get(testbed.app, '/health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('Sign-in pages open without sign-in: /sign-in, /setup and their script and style files', async () => {
    for (const url of ['/sign-in', '/setup']) {
      const page = await get(testbed.app, url);
      expect(page.statusCode, url).toBe(200);
      expect(page.headers['content-type'], url).toContain('text/html');
      const assets = [...page.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]!);
      expect(assets.length, url).toBeGreaterThan(0);
      for (const asset of assets) {
        expect((await get(testbed.app, asset)).statusCode, asset).toBe(200);
      }
    }
  });

  it('Sign-in pages open without sign-in: the sign-in and setup steps answer signed out', async () => {
    const signIn = await post(testbed.app, '/api/access/sign-in/options', {});
    expect(signIn.statusCode).toBe(200);
    expect(signIn.headers['cache-control']).toBe('no-store');
    const setup = await post(testbed.app, '/api/access/setup/options', { token: 'made-up' });
    expect(setup.statusCode).toBe(400);
  });

  it('a signed-in request to the sign-in page goes to the tool', async () => {
    const response = await get(testbed.app, '/sign-in', session);
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/');
  });

  it("a signed-in page request answers the UI's page", async () => {
    for (const url of pages) {
      const response = await get(testbed.app, url, session);
      expect(response.statusCode, url).toBe(200);
      expect(response.body, url).toContain('<div id="root"></div>');
    }
  });

  it('a signed-in call to an unknown API route gets a plain 404, not cached', async () => {
    const response = await get(testbed.app, '/api/nope', session);
    expect(response.statusCode).toBe(404);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('an oddly written address does not reach a signed-in route as a public one', async () => {
    for (const url of [
      '/u/../api/access/session',
      '/assets/../api/access/session',
      '//api/access/session',
    ]) {
      const response = await get(testbed.app, url);
      expect(response.body, url).not.toContain('displayName');
    }
  });
});
