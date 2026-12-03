---
type: Decision
title: The passkey's relying party is the public address, so the production domain must be final before enrolling
description: The tool reads PUBLIC_URL, the WebAuthn relying party ID is its host, and changing the address makes every passkey useless
owner: vincent.ledreau@dirox.net
status: stable
tags: [access, passkey, domain]
---
# The passkey's relying party is the public address

Date: 2026-12-03 · Jira: MOQ-4 · Change: `openspec/changes/moq-4-owner-sign-in/` (moves to `openspec/changes/archive/` when finished) · Follows [passkey sign-in](/decisions/MOQ-4-passkey-sign-in.md)

## Context

A WebAuthn passkey is bound to a relying party ID, which is a host name. The tool runs at `localhost` today and at a company domain after MOQ-29.

## Decision

- A new setting `PUBLIC_URL` (`src/platform/config.ts`) defaults to `http://localhost:<PORT>` for `pnpm dev`. It must be `https://<host>`, or `http://localhost[:port]`, with no path; anything else stops the start with "Invalid setting: PUBLIC_URL …".
- The relying party ID is the host of `PUBLIC_URL`, and the expected origin is its origin. In the production stack, `deploy/compose.yml` sets it from `APP_DOMAIN`.
- WebAuthn needs a secure context (`https://` or `localhost`): the local stack (`https://localhost`) and `pnpm dev` (`http://localhost:3000`) both qualify.

## Alternatives considered

- A separate relying party setting: two values to keep equal, with no use for a mismatch.
- Letting the browser's address decide: unsafe behind a proxy, and a forged Host header could change it.

## Consequences

- Changing `APP_DOMAIN` (from `localhost` to the real subdomain, or any later rename) makes every registered passkey useless: the owner needs a new setup link. That is why this is costly to reverse.
- On production, enrol the owner only once the domain is final ([runbook](/runbooks/owner-access.md)). MOQ-29 settles the domain.
