Jira: MOQ-33
Size: trivial
Path: simple

## Why
Throwaway spike target for master-build's spike MB-3: an unattended cloud run builds a ticket end to end. The ticket only needs a file to exist.

## What Changes
- Adds `docs/agent-spike.md` holding one line of text.
- No behaviour change: no code, spec or configuration is touched.
- Built with /dirox-ticket:build-simple-ticket: no design, tasks or test check.
- No spec change: a documentation file only; no requirement states it.
