// Sessions kept in PostgreSQL, renewed on use (MOQ-4 design D6; spec user-access "Stay signed in").
import { and, eq, gt, lte } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import type { Executor } from './deps.ts';
import { setupLink, userSession, webauthnChallenge } from './schema.ts';
import { hashSecret, looksLikeSecret, newSecret } from './secrets.ts';

/** The session cookie. `__Host-` makes browsers refuse it without Secure, Path=/ or with a Domain. */
export const SESSION_COOKIE = '__Host-moq_session';

const DAY_MS = 86_400_000;
// The sliding renewal writes at most once a minute per session.
const RENEW_AFTER_MS = 60_000;

/** A signed-in session, as found by the gate. `id` is the stored hash, never the secret. */
export interface ActiveSession {
  id: string;
  userId: string;
  expiresAt: Date;
  // True when this lookup moved the expiry forward: the cookie is then sent again.
  renewed: boolean;
}

function expiryFrom(now: Date, sessionDays: number): Date {
  return new Date(now.getTime() + sessionDays * DAY_MS);
}

/** Starts a session for the user and returns its secret, which only the cookie holds. */
export async function startSession(
  db: Executor,
  userId: string,
  now: Date,
  sessionDays: number,
): Promise<{ secret: string; expiresAt: Date }> {
  const secret = newSecret();
  const expiresAt = expiryFrom(now, sessionDays);
  await db
    .insert(userSession)
    .values({ id: hashSecret(secret), userId, createdAt: now, lastUsedAt: now, expiresAt });
  return { secret, expiresAt };
}

/**
 * Finds the unexpired session of a cookie secret, or null. A session last used more than a
 * minute ago is renewed: it then ends `sessionDays` after `now`.
 */
export async function findSession(
  db: Executor,
  secret: string,
  now: Date,
  sessionDays: number,
): Promise<ActiveSession | null> {
  if (!looksLikeSecret(secret)) return null;
  const id = hashSecret(secret);
  const [row] = await db
    .select()
    .from(userSession)
    .where(and(eq(userSession.id, id), gt(userSession.expiresAt, now)));
  if (!row) return null;
  if (now.getTime() - row.lastUsedAt.getTime() <= RENEW_AFTER_MS) {
    return { id, userId: row.userId, expiresAt: row.expiresAt, renewed: false };
  }
  const expiresAt = expiryFrom(now, sessionDays);
  await db.update(userSession).set({ lastUsedAt: now, expiresAt }).where(eq(userSession.id, id));
  return { id, userId: row.userId, expiresAt, renewed: true };
}

/** Ends one session, by its stored id. */
export async function endSession(db: Executor, sessionId: string): Promise<void> {
  await db.delete(userSession).where(eq(userSession.id, sessionId));
}

/**
 * Deletes expired sessions, challenges and setup links. Run when a sign-in or a setup finishes,
 * so the tables stay small without a scheduled job (design D4).
 */
export async function deleteExpired(db: Executor, now: Date): Promise<void> {
  await db.delete(userSession).where(lte(userSession.expiresAt, now));
  await db.delete(webauthnChallenge).where(lte(webauthnChallenge.expiresAt, now));
  await db.delete(setupLink).where(lte(setupLink.expiresAt, now));
}

/**
 * Sends the session cookie: unreadable by page scripts, HTTPS only (browsers count
 * http://localhost as secure), and Lax so opening the tool from a link in another app keeps it.
 */
export function setSessionCookie(reply: FastifyReply, secret: string, sessionDays: number): void {
  reply.setCookie(SESSION_COOKIE, secret, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: sessionDays * 86_400,
  });
}

/** Tells the browser to drop the session cookie. */
export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, secure: true, sameSite: 'lax' });
}
