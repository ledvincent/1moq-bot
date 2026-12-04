import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestbed,
  enrolled,
  get,
  post,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';
import { SESSION_COOKIE } from './sessions.ts';

let testbed: Testbed;
let session: string;

beforeAll(async () => {
  testbed = await createTestbed();
  session = await enrolled(testbed, new SoftAuthenticator());
});

afterAll(async () => {
  await testbed.close();
});

const foreign = [
  ['another site', 'https://evil.example'],
  ['another port', 'http://localhost:3001'],
  ['plain http for an https look-alike', 'http://localhost'],
  ['no Origin header', null],
] as const;

async function challengeCount(): Promise<number> {
  const result = await testbed.database.pool.query<{ n: string }>(
    'select count(*) as n from webauthn_challenge',
  );
  return Number(result.rows[0]?.n);
}

describe('Protected session', () => {
  it.each(foreign)(
    'Cross-site request refused: a signed-in sign-out from %s gets 403 and the session goes on',
    async (_, origin) => {
      const response = await post(testbed.app, '/api/access/sign-out', {}, { session, origin });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: 'cross-site request refused' });
      expect(response.cookies.find((cookie) => cookie.name === SESSION_COOKIE)).toBeUndefined();
      expect((await get(testbed.app, '/api/access/session', session)).statusCode).toBe(200);
    },
  );

  it('Cross-site request refused: the public sign-in step from another site gets 403 and stores nothing', async () => {
    const before = await challengeCount();
    const response = await post(
      testbed.app,
      '/api/access/sign-in/options',
      {},
      { origin: 'https://evil.example' },
    );
    expect(response.statusCode).toBe(403);
    expect(await challengeCount()).toBe(before);
  });

  it('Cross-site request refused: every changing method is checked, signed out too', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const response = await testbed.app.inject({
        method,
        url: '/api/leads',
        headers: { origin: 'https://evil.example' },
      });
      expect(response.statusCode, method).toBe(403);
    }
  });

  it('reading is not a change: a GET with another Origin is answered', async () => {
    const response = await testbed.app.inject({
      method: 'GET',
      url: '/api/access/session',
      headers: { origin: 'https://evil.example' },
      cookies: { [SESSION_COOKIE]: session },
    });
    expect(response.statusCode).toBe(200);
  });

  it('a POST from the tool itself passes the check', async () => {
    const response = await post(testbed.app, '/api/access/sign-in/options', {});
    expect(response.statusCode).toBe(200);
  });

  it('the unsubscribe path is exempt: a POST under /u/ without Origin is not refused with 403', async () => {
    const response = await testbed.app.inject({ method: 'POST', url: '/u/some-token' });
    expect(response.statusCode).not.toBe(403);
  });
});
