---
type: Decision
title: Access tables hold only hashes and public keys, with expiry judged on an injected clock
description: Five new tables for the owner, passkeys, sessions, setup links and challenges, secrets stored only as SHA-256 hashes, and expired rows deleted when a sign-in or setup finishes
owner: vincent.ledreau@dirox.net
status: stable
tags: [access, data, security]
---
# Access tables hold only hashes and public keys

Date: 2026-12-03 · Jira: MOQ-4 · Change: `openspec/changes/moq-4-owner-sign-in/` (moves to `openspec/changes/archive/` when finished) · Follows [passkey sign-in](/decisions/MOQ-4-passkey-sign-in.md)

## Context

Sign-in needs an account, its passkeys, sessions, setup links and short-lived challenges. A database dump or backup ([encrypted backups](/decisions/MOQ-3-encrypted-backups-with-age.md)) must not hold anything that signs someone in. The previous release must still run on the migrated database ([release by image tag](/decisions/MOQ-3-release-by-image-tag.md)).

## Decision

Tables are in `src/access/schema.ts`, re-exported from `src/platform/db/schema.ts`, with one migration (`drizzle/0001_access.sql`) that only adds tables.

| Table | Holds |
|---|---|
| `app_user` | At most one row, the owner (a unique `singleton` column): display name and a random WebAuthn user ID. No email. |
| `passkey_credential` | Credential ID, public key, signature counter, transports, backup flag, last use. Public keys only. |
| `user_session` | The SHA-256 hash of the session secret, user, last use, expiry. The secret is only in the cookie. |
| `setup_link` | The SHA-256 hash of the link secret, expiry, used and cancelled times. |
| `webauthn_challenge` | A challenge, its purpose (sign-in or setup), its link, its expiry; single use, 5 minutes. |

- Secrets are 32 random bytes from `crypto.randomBytes`, base64url. A plain SHA-256 is enough because they are long random values (no HMAC key to manage).
- Every expiry is compared with a time from an injected clock, not SQL `now()`, so tests can move time.
- Expired sessions, challenges and setup links are deleted whenever a sign-in or a setup finishes, with no scheduled job.

## Alternatives considered

- Storing session and link secrets as they are: a dump would hold working sessions.
- An HMAC with a server key for those hashes: a key to manage and rotate for no gain on random 256-bit values.
- A scheduled cleanup job: another moving part for tables that stay tiny.

## Consequences

- A database dump or backup holds no usable session or setup link.
- Rolling back to a release before MOQ-4 still starts (only tables were added), but it has no sign-in: see [deploy and roll back](/runbooks/deploy-and-rollback.md).
