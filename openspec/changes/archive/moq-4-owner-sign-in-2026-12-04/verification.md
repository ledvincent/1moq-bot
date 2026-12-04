Verified: 2026-12-04 at 19490b9
Full check: the earlier verification.md had no acceptance criteria table, so this is a full report with every table.
Tests: pnpm test → 251/251 passed (0 failed, skipped not reported) (from the build at 255a8a5)
Tests: pnpm test:unit → 151/151 passed (0 failed, skipped not reported) (from the build at 255a8a5)
Tests: IMAGE=1moq-bot:local pnpm test:container → 11/11 passed (0 failed, skipped not reported) (from the build at 255a8a5)
OpenSpec: `openspec validate moq-4-owner-sign-in --strict`: Change 'moq-4-owner-sign-in' is valid

| Requirement | Scenario | Proven by | OK? | Note |
|---|---|---|---|---|
| Sign-in required | Signed-out visitor | src/access/gate.int.test.ts "Signed-out visitor: every page request goes to the sign-in page, with no data" and "...following the redirect shows the sign-in page, the bare UI shell" | yes | 7 page paths, GET and HEAD: 303 to /sign-in with an empty body. Proof 7.1 matches. |
| Sign-in required | Signed-out API call refused | gate.int.test.ts "Signed-out API call refused: any /api/ route gets 401 with no data and no caching" | yes | 5 calls, existing and unknown routes: exact 401 body and no-store. Proof 7.2 matches. |
| Sign-in required | Unsubscribe without sign-in | gate.int.test.ts "Unsubscribe without sign-in: GET and POST under /u/ ..." | yes | GET and POST with no Origin: not 303/401/403, no Location header. Proof 7.3 matches. |
| Sign-in required | Health check without sign-in | gate.int.test.ts "Health check without sign-in: GET /health answers 200" | yes | Proof 7.4 matches. |
| Sign-in required | Sign-in pages open without sign-in | gate.int.test.ts "Sign-in pages open without sign-in: /sign-in, /setup and their script and style files" and "...the sign-in and setup steps answer signed out" | yes | No lead data on these pages: web/src/access.test.tsx checks there is no nav and no sample marker. Proof 7.5 matches. |
| Owner only | Unknown person refused | src/access/sign-in.int.test.ts "Unknown person refused: a passkey not registered to the owner gets no session" | yes | Exact 401 body, no cookie, session row count unchanged. Proof 7.6 matches. |
| Owner only | No sign-up | src/access/setup-link.int.test.ts "No sign-up: without a valid setup link nothing registers and nothing is stored" and "No sign-up: there is no sign-up page or route" | yes | Missing, empty, malformed and made-up tokens, plus an answer to a challenge the tool never issued: app_user and passkey_credential stay at 0. Proof 7.7 matches. |
| Stay signed in | Back the next day | src/access/session.int.test.ts "Back the next day: the tool opens without asking to sign in" and "...still signed in a minute before 30 days without use" | yes | The clock is moved +1 day and +30 days minus 1 minute. Proof 7.8 matches. |
| Stay signed in | Idle too long | session.int.test.ts "Idle too long: more than 30 days after last use, ..." | yes | +30 days 1 minute: 303 to /sign-in and the API gives 401. Proof 7.9 matches. |
| Stay signed in | Session length from the setting | session.int.test.ts "Session length from the setting: with SESSION_DAYS=7 ..." and "...the cookie lasts SESSION_DAYS"; src/platform/config.test.ts "Session length from the setting: SESSION_DAYS=7 gives 7-day sessions" and "...an invalid value (%s) names SESSION_DAYS without the value" | yes | The restart is simulated by rebuilding the app with 7 days. The process exit for a bad SESSION_DAYS is not tested end to end; the shared exit path is tested for DATABASE_URL and DRY_RUN in main.int.test.ts. Proof 7.10 matches. |
| Passkey sign-in | Owner signs in with a passkey | sign-in.int.test.ts "Owner signs in with a passkey: a session starts and the tool opens, signed in" | yes | The soft authenticator stands in for Touch ID. A real browser and passkey were not checked (by-hand 5.2 and 6.1 not run, the owner's choice). Proof 7.11 matches. |
| Setup link | Owner enrols with a setup link | setup-link.int.test.ts "Owner enrols with a setup link: the passkey is registered and the owner is signed in" | yes | Also checks that the new passkey signs in afterwards. Proof 7.12 matches. |
| Setup link | Setup link used twice refused | setup-link.int.test.ts "Setup link used twice refused: a used link is refused and no passkey is added" | yes | Covers the options step and a late verify with options fetched earlier. Proof 7.13 matches. |
| Setup link | Expired setup link refused | setup-link.int.test.ts "Expired setup link refused: used more than 24 hours after it was created" and "...a ceremony started before the expiry and finished after it" | yes | Also "works until a minute before its 24 hours are up". Proof 7.14 matches. |
| Reset access | Reset ends all access | src/access/reset.int.test.ts "Reset ends all access: passkeys removed, sessions ended, unused links refused, old passkey refused" | yes | Two sessions, an unused link and a pending challenge are all refused afterwards. Proof 7.15 matches. |
| Reset access | Back in after a reset | reset.int.test.ts "Back in after a reset: a new setup link registers a passkey and signs the owner in" | yes | The lost passkey is still refused. Proof 7.16 matches. |
| Sign out | Owner signs out | session.int.test.ts "Owner signs out: that device's session ends and sign-in shows, other devices stay signed in"; web/src/access.test.tsx "Owner signs out: the button ends the session and shows the sign-in page" | yes | Proof 7.17 matches. |
| Protected session | Cross-site request refused | src/access/origin-check.int.test.ts "Cross-site request refused: a signed-in sign-out from %s gets 403 and the session goes on" (4 origins), "...the public sign-in step from another site gets 403 and stores nothing", "...every changing method is checked, signed out too" | yes | "Nothing changes" is asserted: the session goes on and the challenge count is unchanged. Proof 7.18 matches. |
| Protected session | Session cookie protected | session.int.test.ts "Session cookie protected: HttpOnly, Secure, SameSite=Lax, and the database holds only a hash" | yes | Also checks __Host- name, Path=/, no Domain, and a 64-hex id per row. Proof 7.19 matches. |

Acceptance criteria:

| # | Criterion | Scenarios | Proven |
|---|---|---|---|
| 1 | Signed out: sign-in page and no lead data; /api/* refused with 401 and no data | Signed-out visitor; Signed-out API call refused | gate.int.test.ts "Signed-out visitor: ..." (2 tests), "Signed-out API call refused: ..." |
| 2 | Unsubscribe page, health check, sign-in and setup pages answer without sign-in | Unsubscribe without sign-in; Health check without sign-in; Sign-in pages open without sign-in | gate.int.test.ts "Unsubscribe without sign-in: ...", "Health check without sign-in: ...", "Sign-in pages open without sign-in: ..." (2 tests) |
| 3 | Owner signs in with the registered passkey and the tool opens | Owner signs in with a passkey | sign-in.int.test.ts "Owner signs in with a passkey: ..." |
| 4 | Unregistered passkey refused; no way to sign up | Unknown person refused; No sign-up | sign-in.int.test.ts "Unknown person refused: ..."; setup-link.int.test.ts "No sign-up: ..." (2 tests) |
| 5 | Setup link registers and signs in; reused or expired link refused | Owner enrols with a setup link; Setup link used twice refused; Expired setup link refused | setup-link.int.test.ts "Owner enrols with a setup link: ...", "Setup link used twice refused: ...", "Expired setup link refused: ..." (2 tests) |
| 6 | Reset removes all passkeys and sessions; only a new link lets the owner in | Reset ends all access; Back in after a reset | reset.int.test.ts "Reset ends all access: ...", "Back in after a reset: ..." |
| 7 | Within 30 days: no sign-in needed; after 30 idle days: sign in again (period from a setting) | Back the next day; Idle too long; Session length from the setting | session.int.test.ts "Back the next day: ..." (2), "Idle too long: ...", "Session length from the setting: ..." (2); config.test.ts "Session length from the setting: ..." (2) |
| 8 | Sign-out ends that device's session and shows the sign-in page | Owner signs out | session.int.test.ts "Owner signs out: ..."; web/src/access.test.tsx "Owner signs out: ..." |
| 9 | Cross-site change refused; cookie HttpOnly and HTTPS-only | Cross-site request refused; Session cookie protected | origin-check.int.test.ts "Cross-site request refused: ..." (3 tests, one with 4 cases); session.int.test.ts "Session cookie protected: ..." |

Unit tests:

| File | Unit with logic | Unit test | OK? |
|---|---|---|---|
| src/platform/config.ts | publicUrl() (default, accepted forms, refusals) | config.test.ts "PUBLIC_URL" group (default, 6 accepted, 9 refused, value never in the message) | yes |
| src/platform/config.ts | sessionDays() (default, limits, blank, invalid) | config.test.ts "SESSION_DAYS" group (7, the limits 1 and 365, blank, 7 invalid values) | yes |
| src/access/secrets.ts | newSecret, hashSecret, looksLikeSecret | secrets.test.ts (length and alphabet, uniqueness, the FIPS "abc" vector, 6 refused shapes) | yes |
| src/access/challenges.ts | challengeOf | challenges.test.ts (normal case and 11 malformed shapes) | yes |
| src/access/challenges.ts | storeChallenge, consumeChallenge (once, 5-minute expiry, purpose) | sign-in.int.test.ts "a challenge works once", "a refused answer still uses up its challenge", "a challenge expires after 5 minutes", "a setup challenge does not sign in" | yes |
| src/access/deps.ts | relyingParty | challenges.test.ts "relyingParty: is the host of the public address, with its origin" | yes |
| src/access/public-paths.ts | isPublic, isApiPath, isUnsubscribePath | public-paths.test.ts (14 public, 15 gated, prefix edges) | yes |
| src/access/public-paths.ts | requestPath (route pattern vs address) | gate.int.test.ts "an oddly written address does not reach a signed-in route as a public one" | yes |
| src/access/gate.ts | registerGate hook (303 / 401 / no-store / signed-in /sign-in to /) | gate.int.test.ts (scenario tests plus "a signed-in request to the sign-in page goes to the tool", "a signed-in page request answers the UI's page", "a signed-in call to an unknown API route gets a plain 404, not cached") | yes |
| src/access/origin-check.ts | registerOriginCheck hook (safe methods, /u/ exemption, exact origin) | origin-check.int.test.ts (4 foreign origins incl. none, every changing method, GET with foreign Origin, own POST, /u/ exempt) | yes |
| src/access/sessions.ts | startSession, findSession (expiry, renewal at most once a minute, malformed cookie), endSession | session.int.test.ts "each use renews the session...", "a renewal sends the cookie again ... a use within a minute writes nothing", "a forged or malformed session cookie counts as signed out", scenario tests | yes |
| src/access/sessions.ts | deleteExpired | session.int.test.ts "Expired rows are cleaned: after %s, ..." (sign-in and setup) | yes |
| src/access/sessions.ts | setSessionCookie, clearSessionCookie | session.int.test.ts "Session cookie protected", "Owner signs out" (value '' and maxAge 0) | yes |
| src/access/session-routes.ts | GET /api/access/session, POST /api/access/sign-out (204, 401) | session.int.test.ts "answers the owner's display name, and nothing else", "Owner signs out", "signing out without a session is refused with 401" | yes |
| src/access/sign-in.ts | options and verify (unknown credential, used/expired/other-purpose challenge, wrong origin, malformed body, counter update) | sign-in.int.test.ts (all 11 tests) | yes |
| src/access/setup-links.ts | createSetupLink (account once, default name), findUsableLink, useSetupLink (atomic) | setup-link.int.test.ts (reuse, expiry, "two uses at the same time"), cli.int.test.ts "creates the account once, named by --name, and \"Owner\" by default" | yes |
| src/access/setup.ts | options and verify (link check, challenge tied to link, known credential, failed check, link left usable) | setup-link.int.test.ts ("a setup challenge only serves the link it was made for", "a passkey already registered is refused and does not use up the link", "a cancelled or failed ceremony leaves the link usable", "enrolling again ... keeps the others", options shape) | yes |
| src/access/reset.ts | resetAccess | reset.int.test.ts (counts returned, keeps account and display name), cli.int.test.ts "with --yes ..." | yes |
| src/access/cli.ts | displayName parsing, runCli branches (setup-link, reset with/without --yes, usage), main (setting error, stdout/stderr) | cli.int.test.ts (all tests, incl. the spawned command) | yes |
| src/access/index.ts | none needed: wiring only (register order) | covered through every *.int.test.ts | yes |
| src/access/schema.ts, src/platform/db/schema.ts, drizzle/0001_access.sql | none needed: table definitions, a re-export and generated SQL (only CREATE TABLE and FKs) | migrate.int.test.ts runs the migration | yes |
| src/platform/http/app.ts, src/main.ts | none needed: they only pass the new options and register the access module | app.int.test.ts, health.int.test.ts, main.int.test.ts | yes |
| web/src/api.ts | api (401 goes to /sign-in), postStep, signOut (204/401 vs other) | access.test.tsx "api", "postStep", "signOut" groups | yes |
| web/src/sign-in.tsx | SignInPage (success, refused, cancelled) | access.test.tsx "sign-in page" group (4 tests) | yes (thin: options not 200 is not tested) |
| web/src/setup.tsx | SetupPage (fragment read and removed, success, refused link, no secret, cancelled) | access.test.tsx "setup page" group (5 tests) | yes (thin: verify answering non-200 is not tested) |
| web/src/App.tsx | App routing by pathname, SignOutButton | access.test.tsx (renders at /sign-in, /setup, /leads; "Owner signs out: the button ...") | yes |
| vite.config.ts | dev proxy Origin rewrite for http://localhost:5173 (one branch) | none; was to be checked by by-hand 5.3, not run | no test, not blocking: dev-server configuration only |
| tests/helpers/soft-authenticator.ts | registration and assertion builder | tests/helpers/soft-authenticator.test.ts (accepted registration, rising counter, another site refused) | yes |

Scope: Close to the tasks. Extra files: src/platform/http/app.test.ts renamed to app.int.test.ts (buildApp now needs a database, so the main-spec page tests moved to the integration suite with a signed-in session); src/platform/queue.int.test.ts and src/platform/db/migrate.int.test.ts get the two new config fields; src/access/deps.ts, src/access/session-routes.ts, tests/helpers/access-testbed.ts and web/src/styles.css are supporting files for planned tasks; okf/ files and .dirox/usage come from close-change and usage tracking. Planned but not done: none (the code of 5.2 and 5.3 exists: web/src/sign-in.tsx, web/src/setup.tsx, vite.config.ts). Unticked tasks: none with checkboxes. 5.2, 5.3 and 6.1 are plain by-hand bullets, not run by the owner's choice (recorded in tasks.md "## By hand"; no scenario's Proof depends on them).

Blocking findings:
- none

Non-blocking findings:
- The spec text and the code differ on /u/*. Requirement "Protected session" says the system SHALL refuse "every state-changing request that does not come from the tool's own address", but /u/* is exempt (design D8, and scenario "Unsubscribe without sign-in" requires a POST under /u/ without Origin to pass). The code follows the design and the scenario, but the requirement text does not mention the exemption. Worth one clause in the requirement before archive.
- vite.config.ts has a branch (it rewrites Origin for localhost:5173) with no automated test. Its only check, by-hand 5.3, was not run.
- Tasks 5.2 and 5.3 put building work (the pages and the proxy, now done and unit-tested) and a by-hand run in one plain bullet, so the building part has no ticked box. test-rules.md says building is a normal task and only the run is by hand.
- Thin coverage: the sign-in page when options do not answer 200; the setup page when verify answers non-200; deleteExpired and findSession for a row whose expiry equals now exactly; the process exit for an invalid SESSION_DAYS at start (only loadConfig is tested for it).
- Nothing was checked in a real browser with a real passkey (Touch ID, Windows Hello, Safari's Secure cookie on http://localhost). The tests use the software authenticator, by design (D11).
- .env.example could not be checked: a deny rule blocks reading it. Task 1.3 is ticked, and deploy/app.env.example has the commented SESSION_DAYS=30 line.
- The skipped counts are not in the builder's results. No .skip or .only was added in the diff.

To run by hand:
- Task 5.2: `pnpm db:up`, `pnpm dev`, `pnpm access:setup-link`. Open the link in Chrome, create the passkey, check the fragment is gone from the address bar, sign out, sign in. The same link opened again shows the refused-link message.
- Task 5.3: with `pnpm dev` running, run `pnpm dev:web`, open http://localhost:5173 signed in and click Sign out.
- Task 6.1: `source deploy/lib.sh`, `moq_compose up -d`, then `moq_compose exec app node src/access/cli.ts setup-link`. At https://localhost in Chrome or Edge: enrol, sign out, sign in, `moq_compose exec app node src/access/cli.ts reset --yes`, check the old passkey is refused, make a new link and enrol again. Note the result in the PR.

Sources:
- dirox-core test-rules.md: what needs a unit test, what makes a test worth keeping, by-hand bullets, and what counts as blocking.
- .claude/CLAUDE.md: the test commands, the owner-access commands added by task 6.4, and the project rules (one module, PostgreSQL only).
- openspec/changes/moq-4-owner-sign-in/verification.md: the earlier findings, checked again here.
- tests/helpers/access-testbed.ts: how the integration tests build the app, move the clock and post with the tool's Origin.
