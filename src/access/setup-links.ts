// One-time setup links: the only way to register a passkey (MOQ-4 design D5; spec user-access
// "Setup link", "Owner only").
import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../platform/db/client.ts';
import type { Executor } from './deps.ts';
import { appUser, setupLink } from './schema.ts';
import { hashSecret, looksLikeSecret, newSecret } from './secrets.ts';

const LINK_MS = 24 * 60 * 60_000;

export const DEFAULT_DISPLAY_NAME = 'Owner';

/**
 * Creates a setup link that works once, for 24 hours, and returns `<publicUrl>/setup#<secret>`.
 * The secret is in the fragment, which browsers never send, so no request log holds it; only
 * its hash is stored. Creates the owner's account first when there is none, with the display
 * name given (an existing account keeps its name).
 */
export async function createSetupLink(
  db: Db,
  options: { publicUrl: string; now: Date; displayName?: string },
): Promise<{ url: string; expiresAt: Date }> {
  const secret = newSecret();
  const expiresAt = new Date(options.now.getTime() + LINK_MS);
  await db.transaction(async (tx) => {
    await tx
      .insert(appUser)
      .values({
        displayName: options.displayName ?? DEFAULT_DISPLAY_NAME,
        webauthnUserId: randomBytes(16),
        createdAt: options.now,
      })
      .onConflictDoNothing({ target: appUser.singleton });
    await tx
      .insert(setupLink)
      .values({ id: hashSecret(secret), createdAt: options.now, expiresAt });
  });
  return { url: `${options.publicUrl}/setup#${secret}`, expiresAt };
}

function usable(id: string, now: Date) {
  return and(
    eq(setupLink.id, id),
    isNull(setupLink.usedAt),
    isNull(setupLink.cancelledAt),
    gt(setupLink.expiresAt, now),
  );
}

/**
 * The stored id of a link that is unused, not cancelled and not expired, or null. A missing,
 * malformed, unknown, used and expired token all give null alike.
 */
export async function findUsableLink(
  db: Executor,
  token: unknown,
  now: Date,
): Promise<string | null> {
  if (!looksLikeSecret(token)) return null;
  const id = hashSecret(token);
  const [row] = await db.select({ id: setupLink.id }).from(setupLink).where(usable(id, now));
  return row?.id ?? null;
}

/**
 * Marks a usable link used, in one statement, and says whether this call did it: of two uses at
 * the same time, the second finds `used_at` set and gets false.
 */
export async function useSetupLink(db: Executor, token: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(setupLink)
    .set({ usedAt: now })
    .where(usable(hashSecret(token), now))
    .returning({ id: setupLink.id });
  return rows.length === 1;
}
