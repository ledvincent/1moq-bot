import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  accessRows,
  createTestbed,
  enrolWith,
  get,
  HOUR,
  newSetupToken,
  post,
  sessionCookieOf,
  signInWith,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';
import { newSecret } from './secrets.ts';

let testbed: Testbed;

beforeEach(async () => {
  testbed = await createTestbed();
});

afterEach(async () => {
  await testbed.close();
});

const REFUSED = { error: 'setup link refused' };

function setupOptions(token: unknown) {
  return post(testbed.app, '/api/access/setup/options', { token });
}

function setupVerify(token: unknown, response: unknown) {
  return post(testbed.app, '/api/access/setup/verify', { token, response });
}

function expectRefused(response: Awaited<ReturnType<typeof setupOptions>>) {
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual(REFUSED);
  expect(sessionCookieOf(response)).toBeUndefined();
}

describe('Setup link', () => {
  it('Owner enrols with a setup link: the passkey is registered and the owner is signed in', async () => {
    const token = await newSetupToken(testbed);
    const passkey = new SoftAuthenticator();
    const verify = await enrolWith(testbed, token, passkey);
    expect(verify.statusCode).toBe(200);
    const session = sessionCookieOf(verify);
    expect(session).toBeDefined();
    expect((await get(testbed.app, '/', session)).statusCode).toBe(200);
    expect((await accessRows(testbed)).passkey_credential).toBe(1);

    // The registered passkey signs in afterwards.
    expect((await signInWith(testbed, passkey)).statusCode).toBe(200);
  });

  it('asks for a discoverable passkey with user verification and no attestation', async () => {
    const response = await setupOptions(await newSetupToken(testbed, 'Ana'));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      rp: { id: 'localhost', name: '1moq-bot' },
      user: { name: 'Ana', displayName: 'Ana' },
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' },
      ],
    });
  });

  it('Setup link used twice refused: a used link is refused and no passkey is added', async () => {
    const token = await newSetupToken(testbed);
    // Options fetched twice before the first use: the second ceremony must still be refused.
    const early = await setupOptions(token);
    expect((await enrolWith(testbed, token, new SoftAuthenticator())).statusCode).toBe(200);

    expectRefused(await setupOptions(token));
    const late = await setupVerify(token, new SoftAuthenticator().register(early.json()));
    expectRefused(late);
    expect((await accessRows(testbed)).passkey_credential).toBe(1);
  });

  it('Expired setup link refused: used more than 24 hours after it was created', async () => {
    const token = await newSetupToken(testbed);
    testbed.advance(24 * HOUR + 60_000);
    expectRefused(await setupOptions(token));
    expect((await accessRows(testbed)).passkey_credential).toBe(0);
  });

  it('Expired setup link refused: a ceremony started before the expiry and finished after it', async () => {
    const token = await newSetupToken(testbed);
    testbed.advance(24 * HOUR - 2 * 60_000);
    const options = await setupOptions(token);
    expect(options.statusCode).toBe(200);
    testbed.advance(3 * 60_000);
    expectRefused(await setupVerify(token, new SoftAuthenticator().register(options.json())));
    expect((await accessRows(testbed)).passkey_credential).toBe(0);
  });

  it('works until a minute before its 24 hours are up', async () => {
    const token = await newSetupToken(testbed);
    testbed.advance(24 * HOUR - 60_000);
    expect((await enrolWith(testbed, token, new SoftAuthenticator())).statusCode).toBe(200);
  });

  it('two uses at the same time: exactly one registers a passkey', async () => {
    const token = await newSetupToken(testbed);
    const first = await setupOptions(token);
    const second = await setupOptions(token);
    const answers = await Promise.all([
      setupVerify(token, new SoftAuthenticator().register(first.json())),
      setupVerify(token, new SoftAuthenticator().register(second.json())),
    ]);
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([200, 400]);
    expect((await accessRows(testbed)).passkey_credential).toBe(1);
  });

  it('a cancelled or failed ceremony leaves the link usable', async () => {
    const token = await newSetupToken(testbed);
    // Cancelled: options fetched, the Touch ID prompt closed, nothing sent back.
    expect((await setupOptions(token)).statusCode).toBe(200);
    // Failed: an answer made for another site.
    const options = await setupOptions(token);
    const wrongSite = new SoftAuthenticator().register(options.json(), {
      origin: 'https://evil.example',
      rpId: 'evil.example',
    });
    expectRefused(await setupVerify(token, wrongSite));

    expect((await enrolWith(testbed, token, new SoftAuthenticator())).statusCode).toBe(200);
  });

  it('enrolling again through a new link adds a passkey and keeps the others', async () => {
    const mac = new SoftAuthenticator();
    const browser = new SoftAuthenticator();
    expect((await enrolWith(testbed, await newSetupToken(testbed), mac)).statusCode).toBe(200);

    const token = await newSetupToken(testbed);
    const options = await setupOptions(token);
    expect(options.json().excludeCredentials).toEqual([
      { id: mac.credentialId, type: 'public-key', transports: ['internal', 'hybrid'] },
    ]);
    const verify = await setupVerify(token, browser.register(options.json()));
    expect(verify.statusCode).toBe(200);

    expect((await accessRows(testbed)).passkey_credential).toBe(2);
    expect((await signInWith(testbed, mac)).statusCode).toBe(200);
    expect((await signInWith(testbed, browser)).statusCode).toBe(200);
  });

  it('a passkey already registered is refused and does not use up the link', async () => {
    const mac = new SoftAuthenticator();
    expect((await enrolWith(testbed, await newSetupToken(testbed), mac)).statusCode).toBe(200);

    // The same passkey offered again, as a browser that ignores excludeCredentials would.
    const token = await newSetupToken(testbed);
    const options = await setupOptions(token);
    expectRefused(await setupVerify(token, mac.register(options.json())));
    expect((await accessRows(testbed)).passkey_credential).toBe(1);

    expect((await enrolWith(testbed, token, new SoftAuthenticator())).statusCode).toBe(200);
  });

  it('a setup challenge only serves the link it was made for', async () => {
    const options = await setupOptions(await newSetupToken(testbed));
    const other = await newSetupToken(testbed);
    expectRefused(await setupVerify(other, new SoftAuthenticator().register(options.json())));
    expect((await accessRows(testbed)).passkey_credential).toBe(0);
  });

  it('the database holds only a hash of the link secret', async () => {
    const token = await newSetupToken(testbed);
    const rows = await testbed.database.pool.query('select * from setup_link');
    expect(rows.rowCount).toBe(1);
    expect(JSON.stringify(rows.rows[0])).not.toContain(token);
  });
});

describe('Owner only', () => {
  it('No sign-up: without a valid setup link nothing registers and nothing is stored', async () => {
    const madeUp = newSecret();
    for (const token of [undefined, '', 'x', madeUp]) {
      expectRefused(await setupOptions(token));
    }
    // A registration answer for a challenge the tool never issued.
    const answer = new SoftAuthenticator().register({
      challenge: 'bm90LWlzc3VlZA',
      user: { id: 'dXNlcg' },
    });
    expectRefused(await setupVerify(madeUp, answer));
    expectRefused(await setupVerify(undefined, answer));

    expect(await accessRows(testbed)).toMatchObject({ app_user: 0, passkey_credential: 0 });
  });

  it('No sign-up: there is no sign-up page or route', async () => {
    const page = await get(testbed.app, '/sign-up');
    expect(page.statusCode).toBe(303);
    expect(page.headers.location).toBe('/sign-in');
    const api = await post(testbed.app, '/api/access/sign-up', {});
    expect(api.statusCode).toBe(401);
  });
});
