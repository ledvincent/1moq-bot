# Rollback caveat for `okf/runbooks/deploy-and-rollback.md`

Draft for `/dirox-kit:close-change`: add this to the "Roll back" section of `okf/runbooks/deploy-and-rollback.md` (MOQ-4 design, Risks).

## Do not roll back past MOQ-4 on a public server

Releases before MOQ-4 have no sign-in: every page and API answers without a session. On a server reachable from the internet (from MOQ-29 on), never deploy a tag older than the first MOQ-4 release, with `--previous` or by name. If such a rollback is needed, take the server off the public address first.

The MOQ-4 migration only adds tables (`app_user`, `passkey_credential`, `user_session`, `setup_link`, `webauthn_challenge`), so an older release still starts on the migrated database. Rolling forward again keeps the passkeys and sessions.
