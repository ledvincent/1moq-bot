import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { describe, expect, it } from 'vitest';
import { LOCAL_SITE, SoftAuthenticator } from './soft-authenticator.ts';

const expected = { expectedOrigin: 'http://localhost:3000', expectedRPID: 'localhost' };

async function registered(authenticator: SoftAuthenticator) {
  const options = await generateRegistrationOptions({
    rpName: '1moq-bot',
    rpID: 'localhost',
    userName: 'Owner',
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const verification = await verifyRegistrationResponse({
    response: authenticator.register(options),
    expectedChallenge: options.challenge,
    requireUserVerification: true,
    ...expected,
  });
  return verification;
}

describe('SoftAuthenticator', () => {
  it('makes a registration that @simplewebauthn/server accepts, with its credential and key', async () => {
    const authenticator = new SoftAuthenticator(LOCAL_SITE);
    const verification = await registered(authenticator);
    expect(verification.verified).toBe(true);
    expect(verification.registrationInfo?.fmt).toBe('none');
    expect(verification.registrationInfo?.userVerified).toBe(true);
    expect(verification.registrationInfo?.credentialBackedUp).toBe(true);
    expect(verification.registrationInfo?.credential.id).toBe(authenticator.credentialId);
    expect(Buffer.from(verification.registrationInfo!.credential.publicKey)).toEqual(
      Buffer.from(authenticator.coseKey()),
    );
  });

  it('makes assertions that @simplewebauthn/server accepts, with a rising counter', async () => {
    const authenticator = new SoftAuthenticator();
    const { registrationInfo } = await registered(authenticator);
    let counter = registrationInfo!.credential.counter;
    for (let i = 0; i < 2; i++) {
      const options = await generateAuthenticationOptions({
        rpID: 'localhost',
        userVerification: 'required',
      });
      const verification = await verifyAuthenticationResponse({
        response: authenticator.authenticate(options),
        expectedChallenge: options.challenge,
        requireUserVerification: true,
        credential: { ...registrationInfo!.credential, counter },
        ...expected,
      });
      expect(verification.verified).toBe(true);
      expect(verification.authenticationInfo.newCounter).toBe(i + 1);
      counter = verification.authenticationInfo.newCounter;
    }
  });

  it('answers for another site when asked, which the server refuses', async () => {
    const authenticator = new SoftAuthenticator();
    const { registrationInfo } = await registered(authenticator);
    const options = await generateAuthenticationOptions({ rpID: 'localhost' });
    await expect(
      verifyAuthenticationResponse({
        response: authenticator.authenticate(options, {
          origin: 'https://evil.example',
          rpId: 'evil.example',
        }),
        expectedChallenge: options.challenge,
        credential: registrationInfo!.credential,
        ...expected,
      }),
    ).rejects.toThrow();
  });
});
