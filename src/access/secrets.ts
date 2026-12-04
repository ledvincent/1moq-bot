import { createHash, randomBytes } from 'node:crypto';

/** A new secret for a session or a setup link: 32 random bytes, base64url (43 characters). */
export function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * The SHA-256 of a secret, hex: the only form stored in the database (MOQ-4 design D4). A plain
 * hash is enough because the secrets are long random values, so there is no key to manage.
 */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/** Whether a value has the shape of a secret from newSecret(); anything else is refused unread. */
export function looksLikeSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}
