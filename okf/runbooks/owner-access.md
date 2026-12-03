---
type: Runbook
title: Owner access - setup link and reset
description: Create a one-time setup link for the owner to register a passkey, send it privately, reset access after a lost or stolen device, and enrol on production only once the domain is final
owner: vincent.ledreau@dirox.net
status: stable
tags: [access, sign-in, passkey]
---
# Owner access: setup link and reset

Jira: MOQ-4 · Change: `openspec/changes/moq-4-owner-sign-in/` (moves to `openspec/changes/archive/` when finished) · Decisions: [passkey sign-in](/decisions/MOQ-4-passkey-sign-in.md), [the relying party](/decisions/MOQ-4-relying-party-is-public-address.md) · Behaviour: `openspec/specs/user-access/spec.md`


The owner signs in with a passkey (Touch ID on the Mac, synced to the iPhone by iCloud Keychain). There is no sign-up page: the developer lets the owner in with a setup link made on the server, and locks everyone out with a reset.

## Before the first enrolment on a server

A passkey is tied to the address it was made on (`APP_DOMAIN`, read by the app as `PUBLIC_URL`). Changing the address later makes every passkey useless, and the owner needs a new setup link. On production, enrol the owner only once the domain is final (after MOQ-29).

## Create a setup link

In the production stack (with `source deploy/lib.sh` done):

```bash
moq_compose exec app node src/access/cli.ts setup-link --name "<owner's display name>"
```

Locally (`pnpm dev`, address `http://localhost:3000`):

```bash
pnpm access:setup-link --name "<owner's display name>"
```

- It prints `<address>/setup#<secret>` and the time it expires. The output goes to your terminal only, not to the service's log.
- The link works once, for 24 hours. `--name` is used only when the account does not exist yet (default "Owner").
- A new link for an owner who already has a passkey adds a passkey (for example, a second browser profile) and keeps the others.

## Send it and check it was used

1. Send the link to the owner through a private channel (not a group chat, not a ticket).
2. The owner opens it on the Mac and clicks "Create passkey", then confirms with Touch ID. The tool opens, signed in.
3. Ask the owner to confirm it worked. If the owner's link is refused ("This setup link has been used or has expired"), someone else may have used it first: reset access (below), then create a new link.

A closed or cancelled Touch ID prompt does not use up the link: the owner clicks "Create passkey" again.

## Reset access (lost or stolen device)

In the production stack:

```bash
moq_compose exec app node src/access/cli.ts reset --yes
```

Locally:

```bash
pnpm access:reset --yes
```

- It removes every passkey, ends every session on every device, and cancels every unused setup link, in one transaction. It prints how many it removed. The account and its display name stay.
- Without `--yes` it changes nothing, says what it would do, and exits with 1.
- Afterwards, create a new setup link and send it as above. The owner's devices may still show the old passkey in the password manager: it is refused, and the owner may delete it from iCloud Keychain.

## Settings

- `SESSION_DAYS` in `app.env` (default 30, from 1 to 365): days the owner stays signed in without using the tool. A change takes effect at the next restart.
- `PUBLIC_URL` is set by `deploy/compose.yml` from `APP_DOMAIN`; `pnpm dev` defaults it to `http://localhost:<PORT>`.
