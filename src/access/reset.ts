import { and, isNull } from 'drizzle-orm';
import type { Db } from '../platform/db/client.ts';
import { passkeyCredential, setupLink, userSession, webauthnChallenge } from './schema.ts';

/**
 * Resets access after a lost or stolen device, in one transaction (MOQ-4 design D9; spec
 * user-access "Reset access"): deletes every passkey, session and challenge and cancels every
 * unused setup link. The account row stays, so the display name survives. Afterwards only a new
 * setup link lets the owner in. Returns how many of each it removed or cancelled.
 */
export async function resetAccess(
  db: Db,
  now: Date,
): Promise<{ passkeys: number; sessions: number; setupLinks: number }> {
  return db.transaction(async (tx) => {
    const passkeys = await tx.delete(passkeyCredential).returning({ id: passkeyCredential.id });
    const sessions = await tx.delete(userSession).returning({ id: userSession.id });
    await tx.delete(webauthnChallenge);
    const setupLinks = await tx
      .update(setupLink)
      .set({ cancelledAt: now })
      .where(and(isNull(setupLink.usedAt), isNull(setupLink.cancelledAt)))
      .returning({ id: setupLink.id });
    return {
      passkeys: passkeys.length,
      sessions: sessions.length,
      setupLinks: setupLinks.length,
    };
  });
}
