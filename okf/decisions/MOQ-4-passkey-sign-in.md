---
type: Decision
title: The owner signs in with a passkey, checked by the tool itself
description: Sign-in is a WebAuthn passkey with no outside service, one owner account made by a setup link, checked with @simplewebauthn and @fastify/cookie at exact versions
owner: vincent.ledreau@dirox.net
status: stable
tags: [access, sign-in, passkey]
---
# The owner signs in with a passkey, checked by the tool itself

Date: 2026-12-03 · Jira: MOQ-4 · Change: `openspec/changes/moq-4-owner-sign-in/` (moves to `openspec/changes/archive/` when finished) · Specified in `openspec/specs/user-access/spec.md`

## Context

The tool will sit at a public address ([cloud web service](/decisions/MOQ-1-cloud-web-service.md)), so every page except the unsubscribe page and the health check needs sign-in, and only the owner may sign in. The kickoff left the free method to this ticket: Google sign-in or a passkey.

## Decision

The owner signs in with a passkey (WebAuthn): Touch ID on the Mac, synced to the iPhone by iCloud Keychain; Windows Hello or a password manager's passkey in Chrome and Edge on a PC. The tool is the WebAuthn relying party itself, so no outside service sits in the sign-in path.

- One account, no sign-up. The developer enrols the owner with a one-time setup link made by a command run in the app container ([runbook](/runbooks/owner-access.md)).
- Libraries, each at an exact version: `@simplewebauthn/server` 14.1.0 and `@simplewebauthn/browser` 14.0.0 (registration and authentication checks, browser calls), `@fastify/cookie` 11.1.5. They are listed in [the tech stack](/architecture/tech-stack.md).
- The gate and the cross-site check judge a matched route by its route pattern, and the UI's files and unknown addresses by the address, so an oddly written address cannot reach a signed-in route as if it were a public path. This was settled while building.
- A sign-in or setup verification runs in one transaction that commits even when the request is refused, so a challenge never works twice and a failed ceremony leaves the setup link usable. This was settled while building.

## Alternatives considered

- **Google sign-in (OpenID Connect)**: needs the owner's Google account and an OAuth client per environment, adds a data processor, needs an external-service interface with a fake (project rule), and makes sign-in depend on Google being up.
- **A password**: something to remember and to brute-force; it needs rate limiting and an email reset flow, and the tool has no mailbox for that.
- **Magic links by email**: no company mailbox yet, and the [send gate](/decisions/MOQ-1-send-gate.md) is the only path to the mailbox.
- **Writing the WebAuthn checks by hand**: CBOR, COSE keys and signature formats are easy to get subtly wrong.
- **`@fastify/session`** (cookie signing and store adapters nobody needs: a session is one table lookup) and **`@fastify/csrf-protection`** (tokens in every form; an Origin check is enough for a JSON API used by one origin).

## Consequences

- No password and no third party to leak or to be down. Losing every device needs the developer: reset access, then a new setup link.
- Passkeys are tied to the address they were made on: see [the relying party decision](/decisions/MOQ-4-relying-party-is-public-address.md).
- The tests use a software authenticator (`tests/helpers/soft-authenticator.ts`), so no real device is needed.
