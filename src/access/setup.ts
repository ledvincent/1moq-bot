// Enrolment through a setup link (MOQ-4 design D5; spec user-access "Setup link", "Owner only").
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { challengeOf, consumeChallenge, storeChallenge } from './challenges.ts';
import { relyingParty, type AccessOptions } from './deps.ts';
import { appUser, passkeyCredential } from './schema.ts';
import { hashSecret, looksLikeSecret } from './secrets.ts';
import { deleteExpired, setSessionCookie, startSession } from './sessions.ts';
import { findUsableLink, useSetupLink } from './setup-links.ts';

// One answer for a missing, malformed, unknown, used, cancelled or expired link: no detail.
const REFUSED = { error: 'setup link refused' };

// ES256 and RS256 (COSE algorithm IDs).
const ALGORITHMS = [-7, -257];

/**
 * `POST /api/access/setup/options {token}` and `/verify {token, response}`, both public. Only a
 * usable link gets registration options; verify registers the passkey, uses up the link and
 * starts a session in one transaction. A failed or cancelled ceremony leaves the link usable.
 */
export function registerSetup(app: FastifyInstance, options: AccessOptions): void {
  const rp = relyingParty(options.publicUrl);

  app.post('/api/access/setup/options', async (request, reply) => {
    const token = (request.body as { token?: unknown } | undefined)?.token;
    const now = options.now();
    const linkId = await findUsableLink(options.db, token, now);
    const [user] = linkId ? await options.db.select().from(appUser) : [];
    if (!linkId || !user) return reply.code(400).send(REFUSED);

    const existing = await options.db
      .select({ id: passkeyCredential.id, transports: passkeyCredential.transports })
      .from(passkeyCredential);
    const registration = await generateRegistrationOptions({
      rpName: rp.name,
      rpID: rp.id,
      userName: user.displayName,
      userDisplayName: user.displayName,
      userID: new Uint8Array(user.webauthnUserId),
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      supportedAlgorithmIDs: ALGORITHMS,
      excludeCredentials: existing,
    });
    await storeChallenge(options.db, registration.challenge, 'setup', now, linkId);
    return registration;
  });

  app.post('/api/access/setup/verify', async (request, reply) => {
    const body = request.body as { token?: unknown; response?: unknown } | undefined;
    const token = body?.token;
    const challenge = challengeOf(body?.response);
    if (!looksLikeSecret(token) || !challenge) return reply.code(400).send(REFUSED);
    const now = options.now();

    // Commits even on a refusal (the challenge stays used up); the link is only marked used
    // once the passkey checks out.
    const secret = await options.db.transaction(async (tx) => {
      const consumed = await consumeChallenge(tx, challenge, 'setup', now);
      if (consumed?.setupLinkId !== hashSecret(token)) return null;
      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response: body?.response as RegistrationResponseJSON,
          expectedChallenge: challenge,
          expectedOrigin: rp.origin,
          expectedRPID: rp.id,
          requireUserVerification: true,
          supportedAlgorithmIDs: ALGORITHMS,
        });
      } catch {
        return null;
      }
      if (!verification.verified) return null;
      const { credential, credentialBackedUp } = verification.registrationInfo;
      const [known] = await tx
        .select({ id: passkeyCredential.id })
        .from(passkeyCredential)
        .where(eq(passkeyCredential.id, credential.id));
      const [user] = await tx.select().from(appUser);
      if (known || !user) return null;
      if (!(await useSetupLink(tx, token, now))) return null;

      await tx.insert(passkeyCredential).values({
        id: credential.id,
        userId: user.id,
        publicKey: credential.publicKey,
        counter: credential.counter,
        transports: credential.transports ?? [],
        backedUp: credentialBackedUp,
        createdAt: now,
      });
      const session = await startSession(tx, user.id, now, options.sessionDays);
      return session.secret;
    });
    if (!secret) return reply.code(400).send(REFUSED);

    await deleteExpired(options.db, now);
    setSessionCookie(reply, secret, options.sessionDays);
    return { signedIn: true };
  });
}
