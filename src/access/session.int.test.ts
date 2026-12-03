import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestbed,
  DAY,
  enrolled,
  get,
  post,
  sessionCookieOf,
  signInWith,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';
import { SESSION_COOKIE } from './sessions.ts';

const MINUTE = 60_000;

let testbed: Testbed;

beforeEach(async () => {
  testbed = await createTestbed();
});

afterEach(async () => {
  await testbed.close();
});

async function opensSignedIn(session: string): Promise<boolean> {
  const page = await get(testbed.app, '/', session);
  if (page.statusCode === 200) return true;
  expect(page.statusCode).toBe(303);
  expect(page.headers.location).toBe('/sign-in');
  return false;
}

describe('Stay signed in', () => {
  it('Back the next day: the tool opens without asking to sign in', async () => {
    const session = await enrolled(testbed, new SoftAuthenticator());
    testbed.advance(DAY);
    const page = await get(testbed.app, '/', session);
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect((await get(testbed.app, '/api/access/session', session)).statusCode).toBe(200);
  });

  it('Back the next day: still signed in a minute before 30 days without use', async () => {
    const session = await enrolled(testbed, new SoftAuthenticator());
    testbed.advance(30 * DAY - MINUTE);
    expect(await opensSignedIn(session)).toBe(true);
  });

  it('Idle too long: more than 30 days after last use, the session has ended and sign-in shows', async () => {
    const session = await enrolled(testbed, new SoftAuthenticator());
    testbed.advance(30 * DAY + MINUTE);
    expect(await opensSignedIn(session)).toBe(false);
    const api = await get(testbed.app, '/api/access/session', session);
    expect(api.statusCode).toBe(401);
  });

  it('each use renews the session: 30 days count from the last use, not from the sign-in', async () => {
    const session = await enrolled(testbed, new SoftAuthenticator());
    testbed.advance(20 * DAY);
    expect(await opensSignedIn(session)).toBe(true);
    testbed.advance(20 * DAY);
    expect(await opensSignedIn(session)).toBe(true);
    testbed.advance(30 * DAY + MINUTE);
    expect(await opensSignedIn(session)).toBe(false);
  });

  it('a renewal sends the cookie again with a fresh 30 days; a use within a minute writes nothing', async () => {
    const session = await enrolled(testbed, new SoftAuthenticator());
    const soon = await get(testbed.app, '/', session);
    expect(sessionCookieOf(soon)).toBeUndefined();
    const before = await testbed.database.pool.query('select expires_at from user_session');

    testbed.advance(2 * MINUTE);
    const later = await get(testbed.app, '/', session);
    const cookie = later.cookies.find((entry) => entry.name === SESSION_COOKIE);
    expect(cookie?.value).toBe(session);
    expect(cookie?.maxAge).toBe(30 * 86_400);
    const after = await testbed.database.pool.query('select expires_at from user_session');
    expect(after.rows[0].expires_at.getTime() - before.rows[0].expires_at.getTime()).toBe(
      2 * MINUTE,
    );
  });

  it('Session length from the setting: with SESSION_DAYS=7 sessions end after 7 days without use', async () => {
    await testbed.restart(7);
    const session = await enrolled(testbed, new SoftAuthenticator());
    testbed.advance(7 * DAY - MINUTE);
    expect(await opensSignedIn(session)).toBe(true);
    testbed.advance(7 * DAY + MINUTE);
    expect(await opensSignedIn(session)).toBe(false);
  });

  it('Session length from the setting: the cookie lasts SESSION_DAYS', async () => {
    await testbed.restart(7);
    const passkey = new SoftAuthenticator();
    await enrolled(testbed, passkey);
    const signIn = await signInWith(testbed, passkey);
    const cookie = signIn.cookies.find((entry) => entry.name === SESSION_COOKIE);
    expect(cookie?.maxAge).toBe(7 * 86_400);
  });

  it('a forged or malformed session cookie counts as signed out', async () => {
    await enrolled(testbed, new SoftAuthenticator());
    for (const forged of ['x', 'A'.repeat(43), '']) {
      expect(await opensSignedIn(forged), forged).toBe(false);
    }
  });
});

describe('GET /api/access/session', () => {
  it("answers the owner's display name, and nothing else", async () => {
    const session = await enrolled(testbed, new SoftAuthenticator());
    const response = await get(testbed.app, '/api/access/session', session);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ displayName: 'Owner' });
  });
});

describe('Sign out', () => {
  it("Owner signs out: that device's session ends and sign-in shows, other devices stay signed in", async () => {
    const passkey = new SoftAuthenticator();
    const mac = await enrolled(testbed, passkey);
    const phone = sessionCookieOf(await signInWith(testbed, passkey))!;
    expect(phone).toBeDefined();

    const signOut = await post(testbed.app, '/api/access/sign-out', {}, { session: mac });
    expect(signOut.statusCode).toBe(204);
    const cleared = signOut.cookies.find((entry) => entry.name === SESSION_COOKIE);
    expect(cleared?.value).toBe('');
    expect(cleared?.maxAge).toBe(0);

    expect(await opensSignedIn(mac)).toBe(false);
    expect(await opensSignedIn(phone)).toBe(true);
  });

  it('signing out without a session is refused with 401', async () => {
    const response = await post(testbed.app, '/api/access/sign-out', {});
    expect(response.statusCode).toBe(401);
  });
});

describe('Protected session', () => {
  it('Session cookie protected: HttpOnly, Secure, SameSite=Lax, and the database holds only a hash', async () => {
    const passkey = new SoftAuthenticator();
    await enrolled(testbed, passkey);
    const signIn = await signInWith(testbed, passkey);
    const cookie = signIn.cookies.find((entry) => entry.name === SESSION_COOKIE);
    expect(cookie).toMatchObject({
      name: '__Host-moq_session',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 30 * 86_400,
    });
    expect(cookie).not.toHaveProperty('domain');
    const secret = cookie!.value;
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const rows = await testbed.database.pool.query('select * from user_session');
    expect(rows.rowCount).toBe(2);
    for (const row of rows.rows) {
      expect(JSON.stringify(row)).not.toContain(secret);
      expect(row.id).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
