#!/usr/bin/env node
// pr-check.mjs: checks on a pull request that closing a change was not skipped: the OKF retro
// is answered, a finished OpenSpec change is archived, verified and proven by its tests, and the
// review gates passed (QC and a code review for any code).
// Part of dirox-core. /dirox-project:set-up-repo copies it into projects as
// .github/scripts/pr-check.mjs and replaces it on later runs: do not edit the copy.
// No dependencies: Node 20 or later. Run by .github/workflows/dirox-checks.yml on pull requests,
// so it holds whether or not /dirox-ticket:finish-ticket or /dirox-ticket:review-pr were run.
//
// Environment:
//   PR_BODY         the PR description; in CI the current one is read from GitHub instead, so a
//                   re-run of an old run checks the description as it is now
//   PR_AUTHOR       the PR author's GitHub login: their own approval never passes a gate. Bot PRs
//                   get every check too.
//   PR_DRAFT        "true" for a draft PR: every error is reported as a warning, since a draft
//                   cannot merge and the kit opens drafts long before /dirox-ticket:finish-ticket
//                   writes the Knowledge section, archives the change and QC approves. The
//                   workflow runs again when the PR is marked ready, and then they are errors.
//   PR_HEAD_REF     the PR's branch, for the ticket key (checks 11 to 13); locally, the current branch
//   PR_NUMBER, PR_HEAD_SHA, GITHUB_TOKEN, GITHUB_REPOSITORY
//                   to read the PR's reviews, its comments for a self-review's pre-review, and
//                   its commits' statuses for an agent-held gate, for the gates (checks 11 to 13);
//                   without them it warns
//   BASE_REF        the base to compare with (for example origin/main). In CI it can stay
//                   unset: the checkout is the PR's merge commit, compared with its first parent.
//                   Check 8 reads the history: check out with fetch-depth 0.
// Local run: PR_BODY="$(gh pr view --json body -q .body)" BASE_REF=origin/main node pr-check.mjs
// Exit code: 0 = no errors (warnings allowed), 1 = errors, 2 = bad usage.
//
// Errors:
//   1. A PR that changes okf/ or closes an OpenSpec change (archives one) has no "## Knowledge"
//      section or an empty one; or the section says "No OKF change" with no reason, or the PR
//      changes nothing in okf/ and the section does not say "No OKF change: <reason>" (so "n/a" is
//      not an answer). Any other PR without the section is read as "No OKF change".
//   2. A change archived by this PR marks more decisions "Decision record needed" in its
//      design.md than okf/decisions/ files link to it, plus "No decision record: <reason>"
//      lines in the Knowledge section. "No decision record needed" is not a mark.
//   3. An OpenSpec change this PR touches is still open (openspec/changes/<name>/, not archive/)
//      although every task in its tasks.md is ticked: the work is done but was never archived,
//      so openspec/specs/ would not get its behaviour.
//      An open change with tasks not ticked yet is not built: merging it would leave the ticket
//      with its tests and proposal on the base branch and no code (and a Jira "Done on merge" rule
//      would close it).
//   5. A change archived by this PR (plan-project's <key>-kickoff change aside, and a short change:
//      a simple or trivial one, dirox-core/short-change.md) has no verification.md, its
//      verification lists blocking findings, or a scenario of its specs is missing from the
//      verification.
//   6. A Proof task of a change archived by this PR (the same two aside: a short change has no
//      tasks) ("Test `<scenario>` in `<file>`") names a
//      test file that does not exist, or that does not contain the scenario's name (compared
//      without case, spaces or punctuation, so test_order_total_rounds_up matches
//      "Order total rounds up").
//   9. A test case file this PR adds or changes (test-cases/<feature>/<KEY>.md, or test-cases/<KEY>.md
//      before 3.0.0) is not well formed
//      (test-cases-check.mjs, which sits next to this script).
//  10. (gone in 2.1.8: QC's cases, automated or manual, are QC's to run; no developer test proves them)
//  11. QC gate: the PR changes code, and no QC reviewer (.github/qc-reviewers) has an approval
//      that still covers it (approval.mjs, which sits next to this script, says what code is).
//  12. Code review gate: the PR changes code, and no code reviewer (.github/code-reviewers) other
//      than the author and QC's approver has an approval that still covers it. On a small team
//      (approval.mjs): QC's approval passes it too when code-reviewers names only the author and
//      that approver; a "Self-reviewed: <reason>" line passes it when code-reviewers names only the
//      author and review-pr's pre-review comment still covers the code.
//      One approval (approval.mjs): when the base's .github/review-gates says "one-approval: yes",
//      an approval from anyone in either reviewer file, not the author, that still covers the code
//      passes both checks 11 and 12.
//      Agent-held gates (approval.mjs): when a base reviewer file holds only "agent", that check is
//      passed by the agent's commit status ("qc-agent" for 11, "review-agent" for 12) that still
//      covers the code, read from GitHub (the workflow's token needs statuses: read); never by an
//      approval. With no token it warns; statuses GitHub does not give are an error like the reviews'.
//  13. (The design gate on large changes, removed in 3.3.3.)
// Warnings:
//   4. The PR touches structural paths (schema, dependencies, deployment, env files) and changes
//      nothing in okf/. The paths come from .github/okf-triggers.json when it exists
//      ({"okf/data/": ["**/migrations/**"], ...}, replacing the defaults below).
//   8. A spec this PR changes loses lines that another change added after this PR's change
//      started (git blame on the base): archiving may have dropped them. A warning, because
//      a deliberate rewording looks the same.
//  15. A ready PR that changes code has an empty "## How to test" section: QC needs the build, the
//      test accounts and data, and the manual cases to run.
//  16. (A large change's design changed after the design approval, removed with the design gate in 3.3.3.)

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const DEFAULT_TRIGGERS = {
  "okf/data/": ["**/migrations/**", "**/alembic/**", "**/*.prisma", "**/schema.sql", "**/schema.rb"],
  "okf/architecture/": [
    "**/package.json", "**/requirements*.txt", "**/pyproject.toml", "**/go.mod", "**/Cargo.toml",
    "**/Gemfile", "**/pom.xml", "**/build.gradle*", "**/composer.json",
  ],
  "okf/runbooks/": [
    "**/Dockerfile*", "**/docker-compose*.y*ml", "**/compose.y*ml", "infra/**", "terraform/**", "**/*.tf",
    "k8s/**", "helm/**", "Procfile", "fly.toml", "vercel.json", "netlify.toml", ".github/workflows/**",
  ],
  "okf/integrations/": ["**/.env.example", "**/.env.sample", "**/.env.template"],
};
// Kit-owned files: updating the kit must not ask for an OKF change.
const IGNORED = [".github/workflows/dirox-checks.yml", ".github/scripts/**"];

const inActions = Boolean(process.env.GITHUB_ACTIONS);
const draft = process.env.PR_DRAFT === "true";
let errors = 0;
let warnings = 0;
function report(level, msg, title = "OKF retro") {
  if (level === "error" && draft) {
    level = "warning";
    msg += " (Draft PR: this becomes an error once the PR is ready for review; /dirox-ticket:build-ticket marks it ready.)";
  }
  if (level === "error") errors++;
  else warnings++;
  console.log(inActions ? `::${level} title=${title}::${msg}` : `${level === "error" ? "ERROR" : "WARN "} ${msg}`);
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
const matchesAny = (file, globs) => globs.some((g) => globToRegExp(g).test(file));

// A section of the PR description ("Knowledge", "How to test"), without HTML comments and the
// template's "_Pending: ..._" lines (what fills the section and when, shown until it is filled); null
// when absent.
function bodySection(body, heading) {
  const lines = body.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n").filter((l) => !/^\s*_Pending:.*_\s*$/.test(l));
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\b`, "i").test(l.trim()));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l.trim()));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join("\n").trim();
}

// The base the PR merges into, and the PR's own head.
function commits() {
  if (process.env.BASE_REF) return { base: git("merge-base", process.env.BASE_REF, "HEAD"), head: git("rev-parse", "HEAD") };
  const parents = git("rev-list", "--parents", "-n", "1", "HEAD").split(" ");
  if (parents.length === 3) return { base: parents[1], head: parents[2] };
  console.error("pr-check: HEAD is not a merge commit; set BASE_REF (for example origin/main)");
  process.exit(2);
}

// The change ID of an archive folder: <id>-<date>, or <date>-<id> before kit 1.4.0.
const changeId = (dir) => dir.replace(/-\d{4}-\d{2}-\d{2}$/, "").replace(/^\d{4}-\d{2}-\d{2}-/, "");
// Text compared without case, spaces or punctuation.
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function specScenarios(dir) {
  const out = [];
  const walkSpecs = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walkSpecs(p);
      else if (e.name === "spec.md") {
        for (const m of fs.readFileSync(p, "utf8").matchAll(/^####\s+Scenario:\s*(.+?)\s*$/gm)) out.push(m[1]);
      }
    }
  };
  walkSpecs(path.join(dir, "specs"));
  return out;
}

/**
 * Whether the change folder `dir` is a short change (dirox-core/short-change.md, "Telling a short
 * change apart"): no tasks.md, and a `Path: simple` or `Size: trivial` line among its proposal's
 * header lines (before its first heading). Both are needed, so a stray line never sheds a full
 * change's checks.
 */
function isShortChange(dir) {
  if (fs.existsSync(path.join(dir, "tasks.md"))) return false;
  const pfile = path.join(dir, "proposal.md");
  if (!fs.existsSync(pfile)) return false;
  const header = fs.readFileSync(pfile, "utf8").replace(/\r\n?/g, "\n").split(/^#/m)[0];
  return /^(Path:[ \t]*simple|Size:[ \t]*trivial)[ \t]*$/im.test(header);
}

function isAncestor(a, b) {
  try { execFileSync("git", ["merge-base", "--is-ancestor", a, b], { stdio: "ignore" }); return true; } catch { return false; }
}

if (process.env.PR_BODY === undefined) {
  console.error("pr-check: PR_BODY is not set (the PR description)");
  process.exit(2);
}

const { base, head } = commits();
const changed = git("diff", "--name-status", "--no-renames", base, "HEAD")
  .split("\n").filter(Boolean)
  .map((line) => { const [status, file] = line.split("\t"); return { status, file }; });
const okfChanged = changed.some((c) => c.file.startsWith("okf/"));

// The description as it is now: a re-run of an old run would otherwise check the text from when that
// run started. PR_BODY when GitHub cannot be read.
let prBody = process.env.PR_BODY;
{
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER } = process.env;
  if (GITHUB_TOKEN && GITHUB_REPOSITORY && PR_NUMBER) {
    try {
      const api = process.env.GITHUB_API_URL || "https://api.github.com";
      const res = await fetch(`${api}/repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}`, {
        headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
      });
      if (res.ok) { const pr = await res.json(); if (typeof pr.body === "string" || pr.body === null) prBody = pr.body || ""; }
    } catch { /* keep PR_BODY */ }
  }
}

// Knowledge is decided where a PR changes okf/ or closes an OpenSpec change (the knowledge retro at
// build-ticket's hand-over, or at finish-ticket for what a later fix brought or an older hand-over). Any other PR (a setup, settings, a chore, a trivial fix, a dependency update) with
// no Knowledge section, or an empty one, is read as "No OKF change".
const closesChange = changed.some((c) => c.status === "A" && /^openspec\/changes\/archive\/[^/]+\//.test(c.file));
const written = bodySection(prBody, "Knowledge");
const knowledge = !written && !okfChanged && !closesChange ? "No OKF change: no change closed and nothing in okf/" : written;

// 1. The Knowledge section is answered, where knowledge is decided.
// /dirox-ticket:build-ticket's hand-over writes this section (/dirox-ticket:finish-ticket for an older
// hand-over); the messages say what to put there by hand.
if (knowledge === null) {
  report("error", 'The PR description has no "## Knowledge" section. Hand the PR over with /dirox-ticket:build-ticket (/dirox-ticket:finish-ticket for a PR handed over by an older kit), or add the section from .github/pull_request_template.md.');
} else if (!knowledge) {
  report("error", 'The "Knowledge" section of the PR description is empty. Name the okf/ files this PR adds or changes, or write "No OKF change: <why>".');
} else {
  const none = knowledge.match(/No OKF change\b\s*:?\s*(.*)/i);
  if (none && !none[1].replace(/<reason>/i, "").trim()) {
    report("error", 'Say why there is no OKF change: "No OKF change: <why>".');
  } else if (!none && !okfChanged) {
    report("error", 'This PR changes nothing in okf/, so the "Knowledge" section must say "No OKF change: <why>".');
  }
  if (none && okfChanged) {
    report("warning", 'The description says "No OKF change" but the PR changes files in okf/. List them in the Knowledge section.');
  }
}

// 2. Every "Decision record needed" in a change archived by this PR is recorded or excused.
const excused = (knowledge || "").split("\n").filter((l) => /No decision record\s*:\s*\S/i.test(l)).length;
let neededTotal = 0;
let missingTotal = 0;
const missingIn = [];
const decisionsDir = "okf/decisions";
const decisions = fs.existsSync(decisionsDir)
  ? fs.readdirSync(decisionsDir).filter((f) => f.endsWith(".md") && f !== "index.md")
    .map((f) => fs.readFileSync(path.join(decisionsDir, f), "utf8"))
  : [];
for (const { status, file } of changed) {
  const m = file.match(/^openspec\/changes\/archive\/([^/]+)\/design\.md$/);
  if (status !== "A" || !m || !fs.existsSync(file)) continue;
  // "No decision record needed" is not a mark.
  const needed = (fs.readFileSync(file, "utf8").match(/(?<!\bno\s+)Decision record needed/gi) || []).length;
  if (!needed) continue;
  const dir = m[1];
  const id = changeId(dir);
  const recorded = decisions.filter((d) => d.includes(`openspec/changes/archive/${dir}`) || d.includes(`openspec/changes/${id}/`)).length;
  neededTotal += needed;
  if (recorded < needed) { missingTotal += needed - recorded; missingIn.push(`${dir} (${needed} marked, ${recorded} recorded)`); }
}
if (missingTotal > excused) {
  report("error", `Some decisions marked "Decision record needed" have no file in okf/decisions/: ${missingIn.join(", ")}. /dirox-ticket:build-ticket records them at its hand-over (/dirox-ticket:finish-ticket for a PR handed over by an older kit). To leave one out, add a line "No decision record: <decision> - <why>" to the Knowledge section.`, "Decision not recorded");
}

// 3. A finished change that this PR touches is archived, and an unbuilt one does not merge.
const openChanges = new Set(changed
  .map((c) => c.file.match(/^openspec\/changes\/([^/]+)\//))
  .filter((m) => m && m[1] !== "archive")
  .map((m) => m[1]));
for (const name of openChanges) {
  const tasks = path.join("openspec/changes", name, "tasks.md");
  if (!fs.existsSync(tasks)) continue;
  const text = fs.readFileSync(tasks, "utf8");
  const open = (text.match(/^\s*[-*]\s+\[ \]/gm) || []).length;
  const done = (text.match(/^\s*[-*]\s+\[[xX]\]/gm) || []).length;
  if (done && !open) {
    report("error", `Every task in openspec/changes/${name}/ is done, but the change was never closed, so the main specs miss it. Run /dirox-ticket:finish-ticket.`, "Change not closed");
  } else if (open) {
    report("error", `openspec/changes/${name}/ has ${open} task(s) not done: the change is not built yet, so this PR must not merge (its ticket would be left with no code). Build it with /dirox-ticket:build-ticket, then /dirox-ticket:finish-ticket.`, "Change not built");
  }
}

// 4. Structural paths changed with nothing in okf/.
if (!okfChanged) {
  let triggers = DEFAULT_TRIGGERS;
  const custom = ".github/okf-triggers.json";
  if (fs.existsSync(custom)) {
    try { triggers = JSON.parse(fs.readFileSync(custom, "utf8")); } catch (e) {
      report("warning", `${custom} is not valid JSON (${e.message}); using the defaults`);
    }
  }
  const files = changed.map((c) => c.file).filter((f) => !matchesAny(f, IGNORED));
  for (const [folder, globs] of Object.entries(triggers)) {
    const hits = files.filter((f) => matchesAny(f, globs));
    if (!hits.length) continue;
    const shown = hits.slice(0, 3).join(", ") + (hits.length > 3 ? ` and ${hits.length - 3} more` : "");
    report("warning", `This PR changes ${shown} and nothing in okf/. Check whether ${folder} needs an update.`);
  }
}

// Changes this PR archives (plan-project's <key>-kickoff change writes no code, so it has no
// verification or proof).
const archived = [...new Set(changed
  .filter((c) => c.status === "A")
  .map((c) => c.file.match(/^openspec\/changes\/archive\/([^/]+)\//))
  .filter(Boolean)
  .map((m) => m[1]))]
  .filter((dir) => !changeId(dir).endsWith("-kickoff"));

for (const dir of archived) {
  const root = path.join("openspec/changes/archive", dir);
  const id = changeId(dir);
  const scenarios = specScenarios(root);
  // A short change (a simple or trivial one) has no tasks or verification by design: QC's test of
  // the build is its check. Checks 1 and 8 still apply to it.
  if (!scenarios.length || isShortChange(root)) continue;

  // 5. Verified, with no blocking findings, against every scenario.
  const vfile = path.join(root, "verification.md");
  if (!fs.existsSync(vfile)) {
    report("error", `${id} was closed without being verified. Run /dirox-ticket:check-tests, then /dirox-ticket:finish-ticket again.`, "Not verified");
  } else {
    const v = fs.readFileSync(vfile, "utf8").replace(/\r\n?/g, "\n");
    const blocking = (v.match(/(?<![-\w])Blocking findings:[ \t]*\n([\s\S]*?)(?=\n\s*Non-blocking findings:|$)/i) || [])[1] || "";
    const open = blocking.split("\n").map((l) => l.replace(/^\s*[-*]\s*/, "").trim()).filter((l) => l && !/^none\.?$/i.test(l));
    if (open.length) report("error", `${id}: the verification still lists blocking findings (${open.length}). Fix them and run /dirox-ticket:check-tests again.`, "Not verified");
    const vs = squash(v);
    const missing = scenarios.filter((s) => !vs.includes(squash(s)));
    if (missing.length) report("error", `${id}: the verification does not cover ${missing.map((s) => `"${s}"`).join(", ")} (added after it ran?). Run /dirox-ticket:check-tests again.`, "Not verified");
  }

  // 6. Each Proof task's test file exists and names the scenario.
  const tasksFile = path.join(root, "tasks.md");
  if (fs.existsSync(tasksFile)) {
    const unproven = [];
    for (const m of fs.readFileSync(tasksFile, "utf8").matchAll(/Test\s+`([^`]+)`\s+in\s+`([^`]+)`/g)) {
      const file = m[2].replace(/::.*$/, "").replace(/:\d+$/, "");
      if (!fs.existsSync(file)) unproven.push(`"${m[1]}" (${file} does not exist)`);
      else if (!squash(fs.readFileSync(file, "utf8")).includes(squash(m[1]))) unproven.push(`"${m[1]}" (not found in ${file})`);
    }
    if (unproven.length) report("error", `${id}: no test proves ${unproven.join(", ")}. Each scenario needs a test whose name contains it, in the file its Proof task names.`, "Scenario not proven");
  }
}

// 8. Spec lines another change added after this one started, removed by this PR.
for (const dir of archived) {
  const id = changeId(dir);
  const starts = git("log", "--format=%H", "--diff-filter=A", head, "--", `openspec/changes/${id}/proposal.md`).split("\n").filter(Boolean);
  if (!starts.length) continue;
  const start = starts[starts.length - 1];
  for (const { status, file } of changed) {
    if (status !== "M" || !/^openspec\/specs\/[^/]+\/spec\.md$/.test(file)) continue;
    const dropped = [];
    for (const h of git("diff", "-U0", base, "HEAD", "--", file).matchAll(/^@@ -(\d+)(?:,(\d+))? /gm)) {
      const from = Number(h[1]), count = h[2] === undefined ? 1 : Number(h[2]);
      if (!count) continue;
      for (const line of git("blame", "-l", "-s", "-L", `${from},+${count}`, base, "--", file).split("\n")) {
        const b = line.match(/^\^?([0-9a-f]{40})\s+\d+\)\s?(.*)$/);
        if (b && b[2].trim() && !isAncestor(b[1], start)) dropped.push(b[2].trim());
      }
    }
    if (dropped.length) {
      const shown = dropped.slice(0, 3).map((l) => `"${l.slice(0, 80)}"`).join(", ") + (dropped.length > 3 ? ` and ${dropped.length - 3} more` : "");
      report("warning", `${file} loses lines another change added after ${id} started: ${shown}. If they were not meant to go, add them back to ${id}'s spec.`, "Spec lines dropped");
    }
  }
}

// 9. Test cases (test-cases/<feature>/<KEY>.md; test-cases/<KEY>.md before 3.0.0). The checker sits
// next to this script; a project set up before kit 1.17.0 has no copy, so the checks are skipped
// with a warning.
let testCases = null;
try {
  testCases = await import(new URL("./test-cases-check.mjs", import.meta.url));
} catch {
  if (fs.existsSync("test-cases")) report("warning", "test-cases-check.mjs is missing next to pr-check.mjs, so the test cases were not checked. Run /dirox-project:set-up-repo.", "Test cases");
}
const keyOf = (s) => ((s || "").match(/[A-Z][A-Z0-9]*-\d+/i) || [""])[0].toUpperCase();
const headRef = process.env.PR_HEAD_REF || (() => { try { return git("branch", "--show-current"); } catch { return ""; } })();
if (testCases) {
  // 9. Every test case file this PR adds or changes is well formed.
  for (const { status, file } of changed) {
    if (status === "D" || !/^test-cases\/([^/]+\/)?[^/]+\.md$/.test(file) || /(^|\/)README\.md$/i.test(file) || !fs.existsSync(file)) continue;
    for (const e of testCases.checkTestCases(fs.readFileSync(file, "utf8"), file).errors) report("error", e, "Test cases");
  }
}

// 11-12. The review gates (approval.mjs, next to this script, also says what counts as code).
const prKey = keyOf(headRef) || keyOf(archived.map(changeId)[0]);
let approval = null;
try {
  approval = await import(new URL("./approval.mjs", import.meta.url));
} catch {
  report("error", "approval.mjs is missing next to pr-check.mjs, so the review gates were not checked. Run /dirox-project:set-up-repo.", "Review gates");
}
const TITLES = { qc: "QC gate", code: "Code review gate" };
let code = [];
if (approval) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, PR_HEAD_SHA, PR_AUTHOR } = process.env;
  const prHead = PR_HEAD_SHA || head;
  const online = Boolean(GITHUB_TOKEN && GITHUB_REPOSITORY && PR_NUMBER);
  // Every page of a GitHub list, or null when GitHub does not answer.
  const all = async (route) => {
    const api = process.env.GITHUB_API_URL || "https://api.github.com";
    const out = [];
    try {
      for (let page = 1; page <= 20; page++) {
        const res = await fetch(`${api}/repos/${GITHUB_REPOSITORY}/${route}?per_page=100&page=${page}`, {
          headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
        });
        if (!res.ok) return null;
        const list = await res.json();
        if (!Array.isArray(list)) return null;
        out.push(...list);
        if (list.length < 100) break;
      }
    } catch { return null; }
    return out;
  };
  const reviews = online ? await all(`pulls/${PR_NUMBER}/reviews`) : null;
  // The comments hold review-pr's pre-review, which a self-review needs: read when the description
  // has a "Self-reviewed:" line (an approval.mjs older than 3.0.0 has no selfReview and reads none).
  const comments = online && approval.selfReview?.(prBody) ? await all(`issues/${PR_NUMBER}/comments`) : null;
  code = approval.codeFiles(base, prHead);
  // The agents' commit statuses, only on a project where a gate is agent-held: the PR's commits newest
  // first, stopping for each context at the first commit that has one, as approval.mjs's CLI does.
  const held = approval.agentOnly ? approval.GATES.filter((g) => approval.agentOnly(approval.readReviewers(g, base))) : [];
  let statuses = null;
  if (online && held.length && code.length) {
    statuses = [];
    const left = new Set(held.map((g) => approval.AGENT_CONTEXT[g]));
    for (const sha of approval.statusCommits(base, prHead)) {
      if (!left.size) break;
      const list = await all(`commits/${sha}/statuses`);
      if (!list) { statuses = null; break; }
      const here = list.filter((s) => left.has(s.context));
      statuses.push(...here.map((s) => ({ ...s, sha })));
      for (const s of here) left.delete(s.context);
    }
  }
  for (const v of approval.checkGates({ reviews: reviews || [], author: PR_AUTHOR, base, head: prHead, key: prKey, body: prBody, comments, statuses, number: PR_NUMBER })) {
    if (v.ok) continue;
    if (v.reason === "no-reviewers") report("error", approval.explain(v), TITLES[v.gate]);
    else if (!online && v.agent) report("warning", `${TITLES[v.gate]}: ${prKey || "this PR"} needs a passing ${v.context} status; it could not be checked here (no GitHub token or PR number).`, TITLES[v.gate]);
    else if (!online) report("warning", `${TITLES[v.gate]}: ${prKey || "this PR"} needs an approval from ${v.reviewers.join(", ")}; it could not be checked here (no GitHub token or PR number).`, TITLES[v.gate]);
    else if (v.reason === "agent-statuses-unread") report("error", `${TITLES[v.gate]}: the ${v.context} statuses could not be read from GitHub. Re-run the check.`, TITLES[v.gate]);
    else if (v.agent) report("error", approval.explain(v), TITLES[v.gate]);
    else if (!reviews) report("error", `${TITLES[v.gate]}: the reviews could not be read from GitHub. Re-run the check.`, TITLES[v.gate]);
    else if (v.reason === "self-review-no-comments") report("error", `${TITLES[v.gate]}: the PR's comments could not be read from GitHub, so review-pr's pre-review was not checked. Re-run the check.`, TITLES[v.gate]);
    else report("error", approval.explain(v), TITLES[v.gate]);
  }
}

// 15. A ready PR that changes code tells QC how to test it.
if (!draft && code.length && !bodySection(prBody, "How to test")) {
  report("warning", 'The "How to test" section of the PR description is empty: give QC the build (preview URL or local commands), the test accounts and data by name, and the manual cases to run. /dirox-ticket:build-ticket fills it.', "How to test");
}

console.log(`pr-check: ${draft ? "draft PR, errors reported as warnings, " : ""}${changed.length} file(s) changed, ${neededTotal} decision(s) to record, ${archived.length} change(s) closed, ${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
