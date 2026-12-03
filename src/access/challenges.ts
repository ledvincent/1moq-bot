// WebAuthn challenges: stored with their purpose, single use, 5 minutes (MOQ-4 design D4, D7).
import { and, eq, gt } from 'drizzle-orm';
import type { Executor } from './deps.ts';
import { webauthnChallenge } from './schema.ts';

export type ChallengePurpose = 'sign-in' | 'setup';

const CHALLENGE_MS = 5 * 60_000;

/** Stores a challenge just sent to the browser; a setup challenge is tied to its link. */
export async function storeChallenge(
  db: Executor,
  challenge: string,
  purpose: ChallengePurpose,
  now: Date,
  setupLinkId: string | null = null,
): Promise<void> {
  await db.insert(webauthnChallenge).values({
    challenge,
    purpose,
    setupLinkId,
    expiresAt: new Date(now.getTime() + CHALLENGE_MS),
  });
}

/**
 * Consumes an unexpired challenge of this purpose, so it works once: `DELETE ... RETURNING`
 * lets only one of two requests with the same challenge have it. Returns null when it is
 * unknown, used, expired or made for the other purpose.
 */
export async function consumeChallenge(
  db: Executor,
  challenge: string,
  purpose: ChallengePurpose,
  now: Date,
): Promise<{ setupLinkId: string | null } | null> {
  const [row] = await db
    .delete(webauthnChallenge)
    .where(
      and(
        eq(webauthnChallenge.challenge, challenge),
        eq(webauthnChallenge.purpose, purpose),
        gt(webauthnChallenge.expiresAt, now),
      ),
    )
    .returning({ setupLinkId: webauthnChallenge.setupLinkId });
  return row ?? null;
}

/**
 * The challenge a browser's WebAuthn response answers, read from its `clientDataJSON`, or null
 * when the response does not have that shape. The signature check confirms it afterwards.
 */
export function challengeOf(response: unknown): string | null {
  if (typeof response !== 'object' || response === null) return null;
  const inner = (response as { response?: unknown }).response;
  if (typeof inner !== 'object' || inner === null) return null;
  const clientData = (inner as { clientDataJSON?: unknown }).clientDataJSON;
  if (typeof clientData !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(clientData, 'base64url').toString('utf8'));
    const challenge = (parsed as { challenge?: unknown } | null)?.challenge;
    return typeof challenge === 'string' && challenge ? challenge : null;
  } catch {
    return null;
  }
}
