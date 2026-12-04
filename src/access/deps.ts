import type { Db } from '../platform/db/client.ts';

/** The current time. Injected so the tests can move it (MOQ-4 design D4). */
export type Clock = () => Date;

/** A transaction handle from `db.transaction`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The database or a transaction: what the access functions run their queries on. */
export type Executor = Db | Tx;

/** What the access module needs from the app. */
export interface AccessOptions {
  db: Db;
  // The tool's own origin, from the config PUBLIC_URL.
  publicUrl: string;
  // Days a session lasts without use (config SESSION_DAYS).
  sessionDays: number;
  now: Clock;
}

/**
 * The WebAuthn relying party: its ID is the host of PUBLIC_URL and the only accepted origin is
 * PUBLIC_URL's origin. Changing the address makes every registered passkey useless (design D3).
 */
export function relyingParty(publicUrl: string): { id: string; origin: string; name: string } {
  const url = new URL(publicUrl);
  return { id: url.hostname, origin: url.origin, name: '1moq-bot' };
}
