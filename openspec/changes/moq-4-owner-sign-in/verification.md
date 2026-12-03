Verified: 2026-12-03 at 051cf95
Re-check of d8995c5: the 4 fixed findings (deleteExpired test, the known-credential branch in src/access/setup.ts, the setup page sample-data check, Proof 7.17), the 9 scenarios whose Proof test file changed, and the unit rows for src/access/sessions.ts, src/access/setup.ts and web/src/setup.tsx. All other rows are kept as checked at d8995c5.

Tests: run by build-ticket before the hand-over (pnpm test 248, pnpm test:unit 151, pnpm test:container 11, all passed at the build 233c6a5; the fix round ran only the touched tests, 44 passed)
OpenSpec: openspec validate moq-4-owner-sign-in --strict: valid

All 19 scenarios are proven by named tests, and all 9 acceptance criteria of MOQ-4 are covered by at least one scenario and its test:
- Sign-in required (5 scenarios), Protected session (2): src/access/gate.int.test.ts, src/access/origin-check.int.test.ts, src/access/session.int.test.ts
- Owner only (2), Passkey sign-in, Setup link (3): src/access/sign-in.int.test.ts, src/access/setup-link.int.test.ts
- Stay signed in (3), Sign out: src/access/session.int.test.ts, src/platform/config.test.ts, web/src/access.test.tsx
- Reset access (2): src/access/reset.int.test.ts

Unit tests: every unit with logic has a test. deleteExpired is now covered by "Expired rows are cleaned" in src/access/session.int.test.ts (it fails when deleteExpired does nothing); the known-credential branch by "a passkey already registered is refused and does not use up the link".

Blocking findings:
- none

Non-blocking findings:
- tasks.md keeps the by-hand runs (5.2, 5.3, 6.1) as checkbox tasks; test-rules.md wants plain bullets and a closing "## By hand" list.
- The deleteExpired test does not cover a row whose expiry equals now exactly.
- .env.example could not be checked by the test-checker (a deny rule blocks reading it); task 1.3 is ticked.

To run by hand:
- Task 5.2: pnpm db:up, pnpm dev, pnpm access:setup-link; open the link in Chrome, create the passkey, check the fragment is gone from the address bar, sign out, sign in; the same link again shows the refused-link message.
- Task 5.3: with pnpm dev running, run pnpm dev:web, open http://localhost:5173 signed in, click Sign out.
- Task 6.1: the whole flow at https://localhost in Chrome or Edge on the local production stack (setup link, enrol, sign out, sign in, reset, old passkey refused, new link, enrol again); note the result in the PR.
