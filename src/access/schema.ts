// The access module's tables (MOQ-4 design D4): the owner's account, passkeys, sessions, setup
// links and WebAuthn challenges. Secrets are stored only as their SHA-256 hash.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// At most one row, the owner's: `singleton` is always true and unique. No email or personal
// details (okf/decisions/MOQ-1-personal-data-handling.md).
export const appUser = pgTable(
  'app_user',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    singleton: boolean('singleton').notNull().default(true).unique(),
    displayName: text('display_name').notNull(),
    // The WebAuthn user handle: 16 random bytes, never shown.
    webauthnUserId: bytea('webauthn_user_id').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (table) => [check('app_user_singleton', sql`${table.singleton}`)],
);

// Public keys only: nothing secret.
export const passkeyCredential = pgTable('passkey_credential', {
  // The credential ID, base64url.
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => appUser.id, { onDelete: 'cascade' }),
  publicKey: bytea('public_key').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull(),
  transports: text('transports').array().notNull(),
  backedUp: boolean('backed_up').notNull(),
  createdAt: at('created_at').notNull(),
  lastUsedAt: at('last_used_at'),
});

export const userSession = pgTable('user_session', {
  // SHA-256 of the session secret, hex: the secret itself is only in the cookie.
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => appUser.id, { onDelete: 'cascade' }),
  createdAt: at('created_at').notNull(),
  lastUsedAt: at('last_used_at').notNull(),
  expiresAt: at('expires_at').notNull(),
});

export const setupLink = pgTable('setup_link', {
  // SHA-256 of the link secret, hex.
  id: text('id').primaryKey(),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at').notNull(),
  usedAt: at('used_at'),
  cancelledAt: at('cancelled_at'),
});

// Single use, 5 minutes. A setup challenge is tied to the link it was made for.
export const webauthnChallenge = pgTable('webauthn_challenge', {
  challenge: text('challenge').primaryKey(),
  purpose: text('purpose', { enum: ['sign-in', 'setup'] }).notNull(),
  setupLinkId: text('setup_link_id').references(() => setupLink.id, { onDelete: 'cascade' }),
  expiresAt: at('expires_at').notNull(),
});
