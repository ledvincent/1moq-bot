import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  accessRows,
  createTestbed,
  enrolled,
  enrolWith,
  get,
  newSetupToken,
  post,
  sessionCookieOf,
  signInWith,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';
import { resetAccess } from './reset.ts';

let testbed: Testbed;

beforeEach(async () => {
  testbed = await createTestbed();
});

afterEach(async () => {
  await testbed.close();
});

describe('Reset access', () => {
  it('Reset ends all access: passkeys removed, sessions ended, unused links refused, old passkey refused', async () => {
    const lost = new SoftAuthenticator();
    const mac = await enrolled(testbed, lost);
    const phone = sessionCookieOf(await signInWith(testbed, lost))!;
    const unused = await newSetupToken(testbed);
    // A ceremony in progress when the reset runs.
    const pending = await post(testbed.app, '/api/access/sign-in/options', {});

    const removed = await resetAccess(testbed.database.db, testbed.now());
    expect(removed).toEqual({ passkeys: 1, sessions: 2, setupLinks: 1 });

    for (const session of [mac, phone]) {
      const page = await get(testbed.app, '/', session);
      expect(page.statusCode).toBe(303);
      expect(page.headers.location).toBe('/sign-in');
    }
    expect(
      (await post(testbed.app, '/api/access/setup/options', { token: unused })).statusCode,
    ).toBe(400);
    expect((await signInWith(testbed, lost)).statusCode).toBe(401);
    const answer = lost.authenticate(pending.json());
    const late = await post(testbed.app, '/api/access/sign-in/verify', { response: answer });
    expect(late.statusCode).toBe(401);

    expect(await accessRows(testbed)).toEqual({
      app_user: 1,
      passkey_credential: 0,
      user_session: 0,
      setup_link: 2,
    });
  });

  it("keeps the owner's account and display name", async () => {
    await enrolWith(testbed, await newSetupToken(testbed, 'Ana'), new SoftAuthenticator());
    await resetAccess(testbed.database.db, testbed.now());
    const session = await enrolled(testbed, new SoftAuthenticator());
    expect((await get(testbed.app, '/api/access/session', session)).json()).toEqual({
      displayName: 'Ana',
    });
  });

  it('Back in after a reset: a new setup link registers a passkey and signs the owner in', async () => {
    const lost = new SoftAuthenticator();
    await enrolled(testbed, lost);
    await resetAccess(testbed.database.db, testbed.now());

    const replacement = new SoftAuthenticator();
    const verify = await enrolWith(testbed, await newSetupToken(testbed), replacement);
    expect(verify.statusCode).toBe(200);
    const session = sessionCookieOf(verify);
    expect((await get(testbed.app, '/', session)).statusCode).toBe(200);
    expect((await signInWith(testbed, replacement)).statusCode).toBe(200);
    expect((await signInWith(testbed, lost)).statusCode).toBe(401);
  });
});
