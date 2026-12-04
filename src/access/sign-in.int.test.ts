import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  accessRows,
  createTestbed,
  enrolled,
  get,
  newSetupToken,
  post,
  sessionCookieOf,
  signInWith,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';

let testbed: Testbed;
let owner: SoftAuthenticator;

beforeEach(async () => {
  testbed = await createTestbed();
  owner = new SoftAuthenticator();
  await enrolled(testbed, owner);
});

afterEach(async () => {
  await testbed.close();
});

const REFUSED = { error: 'sign-in refused' };

async function options() {
  const response = await post(testbed.app, '/api/access/sign-in/options', {});
  expect(response.statusCode).toBe(200);
  return response.json<{ challenge: string; rpId: string; userVerification: string }>();
}

function verify(response: unknown) {
  return post(testbed.app, '/api/access/sign-in/verify', { response });
}

async function expectRefused(response: Awaited<ReturnType<typeof verify>>, sessionsBefore: number) {
  expect(response.statusCode).toBe(401);
  expect(response.json()).toEqual(REFUSED);
  expect(sessionCookieOf(response)).toBeUndefined();
  expect((await accessRows(testbed)).user_session).toBe(sessionsBefore);
}

describe('Passkey sign-in', () => {
  it('Owner signs in with a passkey: a session starts and the tool opens, signed in', async () => {
    const response = await signInWith(testbed, owner);
    expect(response.statusCode).toBe(200);
    const session = sessionCookieOf(response);
    expect(session).toBeDefined();
    const page = await get(testbed.app, '/', session);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<div id="root"></div>');
  });

  it("asks for a discoverable passkey with user verification, on the tool's address", async () => {
    const authOptions = await options();
    expect(authOptions.rpId).toBe('localhost');
    expect(authOptions.userVerification).toBe('required');
    expect(authOptions).not.toHaveProperty('allowCredentials.0');
  });

  it('records the passkey use: its counter and last use', async () => {
    await signInWith(testbed, owner);
    const row = await testbed.database.pool.query(
      'select counter, last_used_at from passkey_credential',
    );
    expect(Number(row.rows[0].counter)).toBe(1);
    expect(row.rows[0].last_used_at).toEqual(testbed.now());
  });
});

describe('Owner only', () => {
  it('Unknown person refused: a passkey not registered to the owner gets no session', async () => {
    const before = (await accessRows(testbed)).user_session;
    await expectRefused(await signInWith(testbed, new SoftAuthenticator()), before);
  });

  it('a challenge works once: the same answer sent twice is refused the second time', async () => {
    const answer = owner.authenticate(await options());
    expect((await verify(answer)).statusCode).toBe(200);
    const before = (await accessRows(testbed)).user_session;
    await expectRefused(await verify(answer), before);
  });

  it('a refused answer still uses up its challenge', async () => {
    const authOptions = await options();
    const before = (await accessRows(testbed)).user_session;
    await expectRefused(await verify(new SoftAuthenticator().authenticate(authOptions)), before);
    await expectRefused(await verify(owner.authenticate(authOptions)), before);
  });

  it('a challenge expires after 5 minutes', async () => {
    const answer = owner.authenticate(await options());
    testbed.advance(5 * 60_000 + 1);
    await expectRefused(await verify(answer), (await accessRows(testbed)).user_session);
  });

  it("the owner's passkey answering for another site is refused", async () => {
    const answer = owner.authenticate(await options(), {
      origin: 'https://evil.example',
      rpId: 'evil.example',
    });
    await expectRefused(await verify(answer), (await accessRows(testbed)).user_session);
  });

  it('a setup challenge does not sign in', async () => {
    const token = await newSetupToken(testbed);
    const setupOptions = await post(testbed.app, '/api/access/setup/options', { token });
    const answer = owner.authenticate(setupOptions.json());
    await expectRefused(await verify(answer), (await accessRows(testbed)).user_session);
  });

  it.each([
    ['no body', undefined],
    ['no response', {}],
    ['a response that is not an object', 'x'],
    ['client data that is not JSON', { id: 'x', response: { clientDataJSON: 'bm90IGpzb24' } }],
  ])('a malformed answer (%s) gets the same 401', async (_, response) => {
    await expectRefused(await verify(response), (await accessRows(testbed)).user_session);
  });
});
