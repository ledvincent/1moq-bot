// Passkey sign-in (MOQ-4 design D7; spec user-access "Passkey sign-in", "Owner only").
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { challengeOf, consumeChallenge, storeChallenge } from './challenges.ts';
import { relyingParty, type AccessOptions } from './deps.ts';
import { passkeyCredential } from './schema.ts';
import { deleteExpired, setSessionCookie, startSession } from './sessions.ts';

const REFUSED = { error: 'sign-in refused' };

/**
 * `POST /api/access/sign-in/options` and `/verify`, both public. Discoverable passkeys (no
 * username) with user verification required. An unknown passkey, a used or expired challenge and
 * a failed check all get the same 401 and create nothing; the challenge is used up either way.
 */
export function registerSignIn(app: FastifyInstance, options: AccessOptions): void {
  const rp = relyingParty(options.publicUrl);

  app.post('/api/access/sign-in/options', async () => {
    const authOptions = await generateAuthenticationOptions({
      rpID: rp.id,
      userVerification: 'required',
      allowCredentials: [],
    });
    await storeChallenge(options.db, authOptions.challenge, 'sign-in', options.now());
    return authOptions;
  });

  app.post('/api/access/sign-in/verify', async (request, reply) => {
    const response = (request.body as { response?: unknown } | undefined)?.response;
    const challenge = challengeOf(response);
    const credentialId = (response as { id?: unknown } | undefined)?.id;
    if (!challenge || typeof credentialId !== 'string') return reply.code(401).send(REFUSED);
    const now = options.now();

    // One transaction that commits even on a refusal, so a challenge never works twice.
    const secret = await options.db.transaction(async (tx) => {
      if (!(await consumeChallenge(tx, challenge, 'sign-in', now))) return null;
      const [credential] = await tx
        .select()
        .from(passkeyCredential)
        .where(eq(passkeyCredential.id, credentialId));
      if (!credential) return null;
      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response: response as AuthenticationResponseJSON,
          expectedChallenge: challenge,
          expectedOrigin: rp.origin,
          expectedRPID: rp.id,
          requireUserVerification: true,
          credential: {
            id: credential.id,
            publicKey: new Uint8Array(credential.publicKey),
            counter: credential.counter,
            transports: credential.transports,
          },
        });
      } catch {
        return null;
      }
      if (!verification.verified) return null;
      await tx
        .update(passkeyCredential)
        .set({
          counter: verification.authenticationInfo.newCounter,
          backedUp: verification.authenticationInfo.credentialBackedUp,
          lastUsedAt: now,
        })
        .where(eq(passkeyCredential.id, credential.id));
      const session = await startSession(tx, credential.userId, now, options.sessionDays);
      return session.secret;
    });
    if (!secret) return reply.code(401).send(REFUSED);

    await deleteExpired(options.db, now);
    setSessionCookie(reply, secret, options.sessionDays);
    return { signedIn: true };
  });
}
