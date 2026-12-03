---
type: Integration
title: Jira
description: How this project's Jira is set up - project key, where acceptance criteria live, issue types and hierarchy, the status for each stage and what it means, sprints, estimates, bugs, work that is not development, the dependency link type and the ticket labels; written by /dirox-project:set-up-jira, read by the other commands
owner: vincent.ledreau@dirox.net
status: stable
resource: https://dirox.atlassian.net/browse/MOQ
tags: [jira]
---
# Jira

<!-- Saved as okf/integrations/jira.md by /dirox-project:set-up-jira, in this section order. The commands read it instead of
     guessing. Run /dirox-project:set-up-jira again when the Jira setup changes: it keeps these values, reports only what is
     missing or what Jira now contradicts, and never changes Jira itself. -->

## Project
- Site: `dirox.atlassian.net` (cloud ID `95d0c454-e898-47cf-ae79-94d5aee722c2`)
- Project key: `MOQ` (project name "1MOQ", team-managed)
- Charter epic: `MOQ-1` (labelled `src:intent`; the kickoff epic)

## Acceptance criteria
- Where: description, under the heading "Acceptance criteria"
- Format: bullet list

## Issue types
| Use | Issue type |
|---|---|
| Feature ticket | `Story` |
| Small fix | `Task` (`Bug` for a defect) |
| Bug found by QC | `Subtask` |
| Group of tickets | `Epic` |

## Hierarchy
- Levels: `Epic > Story, Task > Subtask`
- An Epic holds: a group of tickets (`MOQ-1` holds every story and task of the project)
- Children made by automation: none
- Labels and criteria on: the ticket itself

## Status for each stage
The workflow has only `To Do`, `In Progress` and `Done`.

| Stage | Jira status |
|---|---|
| Ticket ready to start | `To Do` |
| Being built | `In Progress` |
| QC testing (optional) | none |
| Needs PM (optional, unattended agent runs) | none (an agent's question to the PM only adds the label `needs-pm`) |
| PR ready for review | `In Progress` (no separate status) |
| Merged | `Done` (moved by the Jira automation in the kit's `jira-done-rule.md`, or by people) |

- What each status means: `To Do`: not started; `In Progress`: being built, through the PR review; `Done`: merged

## Sprints
- Used: no (the backlog; one open sprint exists, holding only the spike `MOQ-33`)
- New tickets go into: no sprint
- Future sprints: not created ahead
- Naming and length: none

## Estimates
- Unit: none (no ticket carries an original estimate or story points)
- On: none; never on: none

## Bugs
- Found in testing: always a Bug ticket (its issue type: `## Issue types`)
- Back after a fix: a new Bug, linked to the first

## Not development work
- Work-type labels: none
- Tickets that are not development work: none

## Dependencies
- Link type: `Blocks` (outward `blocks`, inward `is blocked by`)

## Ticket labels
| What | Where | Values |
|---|---|---|
| Source | label | `src:intent`, `src:kickoff`, `src:claude`, `src:pm` |
| Feature | label `cap:<feature>` | the feature name, as in `openspec/specs/`, or `tooling` for work outside the specs |
| Size | label `size:<value>` | `trivial`, `normal`, `large` (`big`, written before 3.0.0, reads as `large`) |
| Difficulty | label `difficulty:<value>` | `routine`, `tricky` |
| Path | label `path:<value>` | `simple`, `full` |

## Fields
- Story points: none (no story points field in the project; points come from the size labels, trivial 1, normal 3, large 8)

## Conventions
- Summary: none
- Labels or components the team uses: only the kit's labels above (`src:`, `cap:`, `size:`, `difficulty:`, `path:`) and `criteria:draft` on tickets whose criteria are placeholders; no components
- Review turnaround: 2 working days
- Started before the baseline: none
