Verified: 2026-12-03 at 233c6a5
Full check: no earlier verification

Tests: pnpm test: 248/248 passed (from the build at 233c6a5)
Tests: pnpm test:unit: 151/151 passed (from the build at 233c6a5)
Tests: IMAGE=1moq-bot:local pnpm test:container: 11/11 passed (from the build at 233c6a5)
OpenSpec: openspec validate moq-4-owner-sign-in --strict: valid

All 19 scenarios of the change are proven by named tests (src/access/gate, sign-in, setup-link, session, reset, origin-check int tests, src/platform/config.test.ts, web/src/access.test.tsx). All 9 acceptance criteria of MOQ-4 are covered by at least one scenario and its test.

Blocking findings:
- deleteExpired in src/access/sessions.ts is a unit with logic and has no test (fix: one integration test that expired sessions, challenges and setup links are deleted and live rows stay).

Non-blocking findings:
- Thin coverage: the known-credential branch in src/access/setup.ts has no test.
- tasks.md lists the by-hand runs (5.2, 5.3, 6.1) as checkbox tasks; test-rules.md wants a plain list under "## By hand".
- Proof 7.17 names only session.int.test.ts; the sign-in-page half is proved in web/src/access.test.tsx.
- The setup page test does not check the absence of sample data; the sign-in page test does.
- .env.example was not checked (reading it is blocked by a deny rule).

To run by hand:
- Task 5.2: pnpm db:up, pnpm dev, pnpm access:setup-link; open the link in Chrome, create the passkey, check the fragment is gone from the address bar, sign out, sign in; the same link again shows the refused-link message.
- Task 5.3: with pnpm dev running, run pnpm dev:web, open http://localhost:5173 signed in, click Sign out.
- Task 6.1: the whole flow at https://localhost in Chrome or Edge on the local production stack (setup link, enrol, sign out, sign in, reset, old passkey refused, new link, enrol again); note the result in the PR.
