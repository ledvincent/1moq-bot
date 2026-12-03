#!/usr/bin/env node
// approval.mjs: the review gates of a pull request (qc, code) and what counts as code.
// Used by pr-check.mjs in CI, and locally by /dirox-ticket:build-ticket, /dirox-ticket:finish-ticket,
// /dirox-core:show-next-step and /dirox-ticket:review-pr. Part of dirox-core.
// /dirox-project:set-up-repo copies it into projects as .github/scripts/approval.mjs, next to
// pr-check.mjs, which imports it: do not edit the copy.
// No dependencies: Node 20 or later, and git with the PR's history (CI: checkout with fetch-depth 0).
//
// Code is every file outside NOT_CODE below: behaviour (openspec/), knowledge (okf/), QC's test
// cases (test-cases/) and QC's automated tests (test-automation/, since 3.1.0: QC owns them and its
// approval covers them), the usage log (.dirox/), what OpenSpec generates and the files set-up-repo
// writes, plus what the project lists in .github/not-code (read from the base; same format: one path
// or folder per line, "*" for one path segment, "#" comments). Markdown is code.
//
// The gates. Each is passed by an approval, as the PR's reviews give it (the design gate on large
// changes was removed in 3.3.3: a change's size sets only the agents' effort and its size: label):
//   qc      a PR that changes code: the latest review of someone in .github/qc-reviewers is an
//           approval that still covers the code.
//   code    a PR that changes code: the latest review of someone in .github/code-reviewers, not the
//           author, is an approval that still covers the code (codeReviewPolicy says how many).
// An approval at commit A covers the head H when the PR's net code diff is the same at both,
//   git diff -U0 merge-base(base, A)..A   versus   git diff -U0 merge-base(base, H)..H,
// compared file by file with `git patch-id --stable` (line numbers and whitespace ignored). Merging
// the base in, archiving the change and writing knowledge keep an approval; changing the code does not.
// One person passes at most one gate on a PR, so QC and the code review come from two people,
// except on a project that allows one approval for both gates, and on a small team.
//   one approval: when the base's .github/review-gates says "one-approval: yes" (set by
//     /dirox-project:set-up-repo) and neither reviewer file holds only "agent", a gate no one else
//     passed is passed by the approval of anyone in either file, not the author, that still covers the
//     code (reason "one-approval"); a code change after it fails both gates, naming the files. A gate
//     one of whose own reviewers last requested changes stays failed ("changes-requested").
//   A small team, where .github/code-reviewers says who else reads code:
//   the tester reviews the code too: when .github/code-reviewers names nobody but the PR's author
//     and the QC approver, that approver's QC approval passes the code review gate as well;
//   self-review: when it names nobody but the author, a line "Self-reviewed: <reason>" in the PR
//     description passes the code review gate, only with the pre-review
//     comment /dirox-ticket:review-pr posts on the PR (its first or second line, after the verdict,
//     "Automated pre-review by Claude (dirox-ticket:review-pr).", last line "Commit: <full sha>")
//     whose commit still covers the code,
//     as an approval would. The line is not an approval: QC still approves.
// Agent-held gates (an agent-driven project, set by /dirox-project:set-up-repo): a gate whose reviewer
//   file holds only the word "agent" is passed by its agent's commit status, never by a person's
//   approval: "qc-agent" (posted by /dirox-ticket:automate-test-cases) for qc, "review-agent" (posted
//   by /dirox-ticket:review-pr) for code. The first of the PR's commits, newest first, that has a status
//   for the gate's context decides, by its latest status: "success" that still covers the code (as an
//   approval does, above) passes (reason "agent-passed", by = who posted it, at = the commit);
//   "failure" or "error" fails ("agent-failed"); a code change after it gives "code-changed". "agent"
//   next to people's names is ignored (never a login), and statuses pass nothing on a people-held gate.
//   A status is not an approval: merging stays a person's act.
// The reviewer files and .github/review-gates are read from the base, so a PR cannot add its own
// reviewers, hand a gate to an agent or allow one approval for itself.
//
// CLI:
//   gh pr view <n> --json reviews,author,body,comments | node approval.mjs --gate qc|code|all --base <ref> [--head HEAD] [--key PROJ-123]
//     prints a JSON verdict ({gate, needed, ok, reason, by, at, changed, message}, plus agent,
//     context and description for an agent-held gate; for "all", {ok, gates: [...]}). Exit code: 0 =
//     passed or not needed, 1 = not passed, 2 = bad usage.
//     `--json reviews,author` (before 3.0.0) or a bare array of reviews still works: without the
//     description and the comments, a self-review is not seen.
//     The input may carry the agents' statuses as "statuses": [{sha, context, state, creator: {login},
//     description}], newest first per commit as GitHub lists them. Without them, an agent-held gate's
//     statuses are read with `gh api repos/{owner}/{repo}/commits/<sha>/statuses` (gh signed in, in a
//     clone of the GitHub repository: needed only then). A commit GitHub does not know (not pushed:
//     HTTP 404 or 422) has none, and the read goes on to older commits; an authentication, network or
//     server error leaves them unread, and the gate is not passed ("agent-statuses-unread").
//     The input's "number" (the PR's) goes into the review agent's message; without it, "<n>".
//     Tests: DIROX_FACTS_TOOLS names a JSON file answering gh's runs, as for kit-facts.mjs
//     ({"gh <arguments joined by one space>": {stdout, stderr, exit}}; a run it does not list fails).
//   node approval.mjs --code-files --base <ref> [--head HEAD]
//     prints the PR's code files as a JSON array ([] = the PR changes no code). Exit code 0.

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Not code: folders end with "/", files are exact paths, a "*" stands for one path segment.
export const NOT_CODE = [
  "openspec/", "okf/", "test-cases/", "test-automation/", ".dirox/",
  ".claude/CLAUDE.md", ".claude/settings.json", ".claude/skills/openspec-*/", ".claude/commands/opsx/",
  ".github/workflows/dirox-checks.yml", ".github/workflows/testmo.yml",
  ".github/scripts/approval.mjs", ".github/scripts/okf-validate.mjs", ".github/scripts/pr-check.mjs",
  ".github/scripts/test-cases-check.mjs", ".github/scripts/testmo.mjs", ".github/scripts/qc-approval.mjs",
  ".github/pull_request_template.md", ".github/CODEOWNERS", ".github/okf-triggers.json",
  ".github/qc-reviewers", ".github/design-reviewers", ".github/code-reviewers", ".github/not-code",
  ".github/review-gates",
  ".gitattributes", ".gitignore",
];
const pattern = (p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}${p.endsWith("/") ? "" : "$"}`);
const kitPatterns = NOT_CODE.map(pattern);
// Whether a file is code, by the kit's list alone (codeFilter adds the project's .github/not-code).
export const isCode = (file) => !kitPatterns.some((re) => re.test(file));

export const GATES = ["qc", "code"];
// .github/design-reviewers stays in NOT_CODE for the projects that keep it; since CDK-37 nothing reads it.
const PLACEHOLDER = { qc: "QC-REVIEWER", code: "CODE-REVIEWER" };

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 });
}
const tryGit = (...args) => { try { return git(...args); } catch { return null; } };
const exists = (c) => Boolean(c) && tryGit("cat-file", "-e", `${c}^{commit}`) !== null;

// GitHub usernames, one per line, "#" comments and the template's placeholder ignored. Read from the
// base commit only, when there is one (a PR cannot add its own reviewers); else from the working tree.
// "agent" is reserved: a list of it alone is the agent's (agentOnly); next to names it is dropped,
// so it is never matched as a login.
export function readReviewers(gate, base) {
  const file = `.github/${gate}-reviewers`;
  const text = base ? tryGit("show", `${base}:${file}`) ?? "" : fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const names = text.split("\n").map((l) => l.replace(/#.*/, "").trim().replace(/^@/, "")).filter((l) => l && l !== PLACEHOLDER[gate]);
  return agentOnly(names) ? names : names.filter((n) => n.toLowerCase() !== "agent");
}

/**
 * The commit-status context each gate's agent posts on an agent-driven project: `qc-agent` by
 * /dirox-ticket:automate-test-cases, `review-agent` by /dirox-ticket:review-pr.
 */
export const AGENT_CONTEXT = { qc: "qc-agent", code: "review-agent" };

/**
 * The PR's commits an agent status is looked for on: from `head` back to where it left `base`, newest
 * first, at most 100, as full SHAs ([] when git cannot list them).
 */
export function statusCommits(base, head = "HEAD") {
  return (tryGit("rev-list", "--max-count=100", head, `^${base}`) || "").split("\n").map((s) => s.trim()).filter(Boolean);
}

/**
 * Whether a reviewer list is the word `agent` alone: the gate is an agent's on an agent-driven
 * project (design D2 of cdk-36-one-approval-both-gates). A list mixing `agent` with people is people's.
 */
export function agentOnly(reviewers) {
  return reviewers.length > 0 && reviewers.every((r) => r.toLowerCase() === "agent");
}

/**
 * The project's gate settings in .github/review-gates, read like the reviewer files (from the base
 * commit when there is one, so a PR cannot change them for itself; else from the working tree).
 * Returns {oneApproval}: true only for a line "one-approval: yes" (any case, "#" comments ignored);
 * no file, or any other value, is false.
 */
export function readGateSettings(base) {
  const file = ".github/review-gates";
  const text = base ? tryGit("show", `${base}:${file}`) ?? "" : fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const lines = text.split("\n").map((l) => l.replace(/#.*/, "").trim());
  const value = lines.map((l) => l.match(/^one-approval\s*:\s*(.*)$/i)).filter(Boolean).map((m) => m[1].trim().toLowerCase()).pop();
  return { oneApproval: value === "yes" };
}

// The project's own entries in .github/not-code, read like the reviewer files.
export function projectNotCode(base) {
  const file = ".github/not-code";
  const text = base ? tryGit("show", `${base}:${file}`) ?? "" : fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  return text.split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean);
}

// Whether a file is code for this project: the kit's list plus .github/not-code on the base.
const filters = new Map();
export function codeFilter(base) {
  if (!filters.has(base)) {
    const extra = projectNotCode(base).map(pattern);
    filters.set(base, (file) => isCode(file) && !extra.some((re) => re.test(file)));
  }
  return filters.get(base);
}

// How many code approvals a PR needs. The risk-based review policy (A10) will change only this.
export function codeReviewPolicy(/* pr */) {
  return 1;
}

// Reviews from the REST API ({user:{login}, state, commit_id}) or from `gh pr view --json reviews`
// ({author:{login}, state, commit:{oid}}), oldest first, as [{login, who, state, commit}].
export function normalizeReviews(reviews) {
  return (reviews || []).map((r) => {
    const login = r.user?.login || r.author?.login || "";
    return { login, who: login.toLowerCase(), state: r.state, commit: r.commit_id || r.commit?.oid || "" };
  }).filter((r) => r.who && r.state !== "COMMENTED" && r.state !== "PENDING");
}

// The PR's comments from the REST API ({user:{login}, body}) or from `gh pr view --json comments`
// ({author:{login}, body}), oldest first; null when they were not given.
export function normalizeComments(comments) {
  if (!Array.isArray(comments)) return null;
  return comments.map((c) => ({ login: c.user?.login || c.author?.login || "", body: String(c.body || "") }));
}

// The pre-review /dirox-ticket:review-pr posts: its marker line, its last line, and the commit it read.
export const PRE_REVIEW = "Automated pre-review by Claude (dirox-ticket:review-pr).";
export function preReview(comments) {
  let found = null;
  for (const c of comments || []) {
    const body = c.body.replace(/\r\n?/g, "\n").trim();
    const sha = (body.match(/(?:^|\n)\s*Commit:\s*`?([0-9a-f]{40})`?\s*$/i) || [])[1];
    // The verdict line opens the comment, so the marker is its first or second non-empty line;
    // only those two, so a reply quoting or naming the marker further down never counts.
    const top = body.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2);
    if (top.some((l) => l.startsWith(PRE_REVIEW)) && sha) found = { login: c.login, commit: sha.toLowerCase() };
  }
  return found;
}

// The "Self-reviewed: <reason>" line of a PR description: {reason} ("" when none is given), or null.
export function selfReview(body) {
  const lines = String(body || "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const l = lines.find((x) => /^\s*[-*]?\s*\**Self-reviewed\**\s*:/i.test(x));
  if (!l) return null;
  return { reason: l.replace(/^\s*[-*]?\s*\**Self-reviewed\**\s*:\s*\**/i, "").replace(/<reason>/i, "").trim() };
}

// The PR's net code diff from where it left the base, as {file: patch-id}.
function netCodeDiff(base, commit) {
  const mb = git("merge-base", base, commit).trim();
  const out = {};
  for (const f of git("diff", "--name-only", "--no-renames", mb, commit).split("\n").filter(Boolean).filter(codeFilter(base))) {
    const diff = git("diff", "-U0", "--no-renames", mb, commit, "--", f);
    let id = "";
    try { id = execFileSync("git", ["patch-id", "--stable"], { input: diff, encoding: "utf8" }).split(" ")[0]; } catch { /* binary or empty */ }
    out[f] = id || `blob:${(tryGit("rev-parse", `${commit}:${f}`) || "deleted").trim()}`;
  }
  return out;
}

export function codeFiles(base, head = "HEAD") {
  return Object.keys(netCodeDiff(base, head)).sort();
}

// Files whose code differs between the approved commit and the head; [] when the approval covers it,
// null when the approved commit is gone (force-pushed away).
export function codeChangedSince(base, approved, head) {
  if (!exists(approved)) return null;
  const a = netCodeDiff(base, approved);
  const h = netCodeDiff(base, head);
  return [...new Set([...Object.keys(a), ...Object.keys(h)])].filter((f) => a[f] !== h[f]).sort();
}

// Candidates for one gate: the approvals that pass it, by person.
function candidates({ reviews, reviewers, author, base, head }) {
  const list = new Set(reviewers.map((r) => r.toLowerCase()));
  const mine = reviews.filter((r) => list.has(r.who) && r.who !== (author || "").toLowerCase());
  const latest = {};
  for (const r of mine) latest[r.who] = r;
  const pass = [];
  const fail = [];
  for (const r of Object.values(latest)) {
    if (r.state !== "APPROVED") continue;
    const changed = codeChangedSince(base, r.commit, head);
    if (changed && !changed.length) pass.push(r);
    else fail.push({ ...r, reason: changed ? "code-changed" : "commit-missing", changed: changed || [] });
  }
  return { pass, fail, approvals: Object.values(latest).filter((r) => r.state === "APPROVED") };
}

// One person per gate: the assignment that passes the most gates, in the order qc, code.
function assign(needs) {
  let best = null;
  const walk = (i, used, picks, score) => {
    if (i === needs.length) {
      if (!best || score > best.score) best = { score, picks: [...picks] };
      return;
    }
    const { pass, count } = needs[i];
    const choose = (start, chosen) => {
      if (chosen.length === count) {
        walk(i + 1, new Set([...used, ...chosen.map((r) => r.who)]), [...picks, chosen], score + 2 ** (needs.length - i));
        return;
      }
      for (let j = start; j < pass.length; j++) {
        if (!used.has(pass[j].who) && !chosen.some((c) => c.who === pass[j].who)) choose(j + 1, [...chosen, pass[j]]);
      }
    };
    choose(0, []);
    walk(i + 1, used, [...picks, null], score);
  };
  walk(0, new Set(), [], 0);
  return best.picks;
}

// The verdict of every gate: [{gate, needed, ok, reason, by, at, changed, reviewers}]; on a project
// that allows one approval for both gates, each needed gate's reviewers are both files' and
// oneApproval is true. body and comments (the PR's description and comments) are only read for a self-review.
// statuses ([{sha, context, state, creator: {login}, description}], as GitHub lists a commit's statuses,
// plus the commit) decide an agent-held gate, whose verdict has agent: true, context and description;
// null or missing, an agent-held gate is not passed ("agent-statuses-unread"). A people-held gate never reads them.
// number (the PR's, when known) names it in the review agent's message.
export function checkGates({ reviews, author, base, head = "HEAD", key, gates = GATES, body, comments, statuses, number }) {
  const r = normalizeReviews(reviews);
  const code = codeFiles(base, head);
  const out = {};
  const needs = [];
  const passed = {};
  for (const gate of GATES) {
    const reviewers = readReviewers(gate, base);
    const needed = code.length > 0;
    const v = { gate, needed, ok: !needed, reason: "not-needed", reviewers, changed: [], key, number, author: author || "" };
    out[gate] = v;
    if (!needed) continue;
    if (!reviewers.length) { Object.assign(v, { reason: "no-reviewers" }); continue; }
    // An agent-held gate: no person's approval, small-team rule or one approval counts.
    if (agentOnly(reviewers)) { agentGate(v, { statuses, base, head }); continue; }
    const c = candidates({ reviews: r, reviewers, author, base, head });
    v.candidates = c;
    needs.push({ gate, pass: c.pass, count: gate === "code" ? codeReviewPolicy({ key, files: code }) : 1 });
  }
  const picks = assign(needs);
  needs.forEach(({ gate, pass }, i) => {
    const v = out[gate];
    const c = v.candidates;
    delete v.candidates;
    passed[gate] = pass;
    if (picks[i]) return Object.assign(v, { ok: true, reason: "covered", by: picks[i].map((p) => p.login).join(", "), at: picks[i][0].commit });
    if (pass.length) {
      const other = GATES.find((g) => g !== gate && out[g].ok && pass.some((p) => out[g].by?.toLowerCase().split(", ").includes(p.who)));
      return Object.assign(v, { reason: "same-person", by: pass[0].login, other });
    }
    if (!c.approvals.length) return Object.assign(v, { reason: "not-approved" });
    const best = [...c.fail].sort((a, b) => (a.reason === "commit-missing") - (b.reason === "commit-missing") || a.changed.length - b.changed.length)[0];
    if (best) return Object.assign(v, { reason: best.reason, by: best.login, at: best.commit, changed: best.changed });
    return Object.assign(v, { reason: "not-approved" });
  });
  smallTeam(out, { passed, author, base, head, body, comments });
  if (readGateSettings(base).oneApproval && !GATES.some((g) => agentOnly(out[g].reviewers))) oneApproval(out, { reviews: r, author, base, head });
  return gates.map((g) => out[g]);
}

// One approval for both gates (see the header), after the usual rules: each needed gate still not
// passed takes the first approval from either file that covers the code. A gate whose own file lists
// nobody stays failed: the project has not said who reviews it. A gate one of whose own reviewers, not
// the author, last requested changes stays failed too ("changes-requested"): another list's approval
// never overrides them.
function oneApproval(out, { reviews, author, base, head }) {
  const open = GATES.map((g) => out[g]).filter((v) => v.needed && v.reason !== "no-reviewers");
  if (!open.length) return;
  const own = Object.fromEntries(open.map((v) => [v.gate, v.reviewers]));
  const latest = {};
  for (const x of reviews) latest[x.who] = x;
  const me = (author || "").toLowerCase();
  const both = [...new Map([...out.qc.reviewers, ...out.code.reviewers].map((x) => [x.toLowerCase(), x])).values()];
  for (const v of open) Object.assign(v, { reviewers: both, oneApproval: true });
  if (open.every((v) => v.ok)) return;
  const c = candidates({ reviews, reviewers: both, author, base, head });
  const best = [...c.fail].sort((a, b) => (a.reason === "commit-missing") - (b.reason === "commit-missing") || a.changed.length - b.changed.length)[0];
  for (const v of open.filter((x) => !x.ok)) {
    const asked = own[v.gate].map((n) => latest[n.toLowerCase()]).find((x) => x && x.who !== me && x.state === "CHANGES_REQUESTED");
    if (asked) { Object.assign(v, { reason: "changes-requested", by: asked.login, at: asked.commit, changed: [], other: undefined }); continue; }
    if (c.pass.length) Object.assign(v, { ok: true, reason: "one-approval", by: c.pass[0].login, at: c.pass[0].commit, changed: [], other: undefined, selfReviewIgnored: undefined });
    // No approval covers the code: a gate with nothing of its own to say names the stale one's files.
    else if (best && v.reason === "not-approved") Object.assign(v, { reason: best.reason, by: best.login, at: best.commit, changed: best.changed });
  }
}

// A commit's statuses as [{sha, context, state, login, description}], newest first: GitHub lists a
// commit's statuses newest first; created_at or updated_at, when given, decides between two.
function normalizeStatuses(statuses) {
  const list = statuses.map((s, i) => ({
    sha: String(s.sha || s.commit_id || "").toLowerCase(), context: s.context || "", state: String(s.state || "").toLowerCase(),
    login: s.creator?.login || "", description: s.description || "", time: Date.parse(s.created_at || s.updated_at || "") || null, i,
  }));
  return list.sort((a, b) => (a.time !== null && b.time !== null ? b.time - a.time : 0) || a.i - b.i);
}
// An agent-held gate (see the header): the first of the PR's commits, newest first, with a status for
// the gate's context decides, by its latest status, so a later failure always wins over an older
// success. A status on a commit no longer in the branch (force-pushed away) is read last.
function agentGate(v, { statuses, base, head }) {
  const context = AGENT_CONTEXT[v.gate];
  Object.assign(v, { agent: true, context, description: "" });
  if (!Array.isArray(statuses)) return Object.assign(v, { reason: "agent-statuses-unread" });
  const mine = normalizeStatuses(statuses).filter((s) => s.context === context && s.sha);
  const walked = statusCommits(base, head);
  const at = walked.find((sha) => mine.some((s) => s.sha === sha)) || mine.find((s) => !walked.includes(s.sha))?.sha;
  if (!at) return Object.assign(v, { reason: "not-approved" });
  const s = mine.find((x) => x.sha === at);
  const who = { by: s.login, at, description: s.description };
  if (s.state === "failure" || s.state === "error") return Object.assign(v, { reason: "agent-failed", ...who });
  if (s.state !== "success") return Object.assign(v, { reason: "not-approved" });
  const changed = codeChangedSince(base, at, head);
  if (changed && !changed.length) return Object.assign(v, { ok: true, reason: "agent-passed", ...who });
  return Object.assign(v, { reason: changed ? "code-changed" : "commit-missing", changed: changed || [], ...who });
}

// The code review gate on a small team, when no other approval passed it: the tester's approval,
// or a self-review (see the header). Never on an agent-held gate.
function smallTeam(out, { passed, author, base, head, body, comments }) {
  const v = out.code;
  if (!v.needed || v.ok || v.agent || !v.reviewers.length) return;
  const me = (author || "").toLowerCase();
  const others = [...new Set(v.reviewers.map((x) => x.toLowerCase()))].filter((x) => x !== me);
  // The tester reviews the code too: code-reviewers names the author and the QC approver only.
  const qcPass = [...(passed.qc || [])].sort((a, b) => (b.login === out.qc.by) - (a.login === out.qc.by));
  const tester = qcPass.find((p) => others.length === 1 && others[0] === p.who);
  if (tester) return Object.assign(v, { ok: true, reason: "covered-by-qc", by: tester.login, at: tester.commit, changed: [], other: undefined });
  const self = selfReview(body);
  if (!self) return;
  if (others.length) return Object.assign(v, { selfReviewIgnored: v.reviewers.filter((x) => x.toLowerCase() !== me) });
  const fail = (reason, extra = {}) => Object.assign(v, { reason, by: author || "", at: "", changed: [], other: undefined, ...extra });
  if (!self.reason) return fail("self-review-no-reason");
  const list = normalizeComments(comments);
  if (list === null) return fail("self-review-no-comments");
  const pre = preReview(list);
  if (!pre) return fail("self-review-no-pre-review");
  const changed = codeChangedSince(base, pre.commit, head);
  if (changed === null) return fail("self-review-commit-missing", { at: pre.commit });
  if (changed.length) return fail("self-review-code-changed", { at: pre.commit, changed });
  return Object.assign(v, { ok: true, reason: "self-reviewed", by: author || "", at: pre.commit, changed: [], other: undefined, why: self.reason });
}

const short = (s) => (s || "").slice(0, 7);
const list = (files) => files.slice(0, 5).join(", ") + (files.length > 5 ? ` and ${files.length - 5} more` : "");

// The bypass, offered only where no approval can come (the docs' "Bypass" says when it is right).
const BYPASS = " If nobody else can approve, a repository admin can bypass the \"Dirox main\" ruleset and merge: a last resort, explained on the PR and removed straight after (/dirox-core:help bypass).";

// An agent-held gate's message: "passed by the <agent>", never "approved", and, when not passed, the
// command that posts the status. Never the bypass: a status can always come.
function explainAgent(v) {
  const gate = v.gate === "qc" ? "QC gate" : "Code review gate";
  const agent = v.gate === "qc" ? "the QC agent" : "the review agent";
  const run = v.gate === "qc" ? `/dirox-ticket:automate-test-cases ${v.key || "<KEY>"} on the PR's build` : `/dirox-ticket:review-pr ${v.number || "<n>"}`;
  const posted = `${v.context} ${v.reason === "agent-failed" ? "status" : "success"} posted by ${v.by || "someone"} on ${short(v.at)}`;
  if (v.ok) return `${gate}: passed by ${agent} (${posted}).`;
  if (v.reason === "agent-failed") return `${gate}: ${agent} found problems (${posted}): "${v.description || "no description"}". Fix them, then run ${run} again.`;
  if (v.reason === "code-changed") return `${gate}: the code changed since ${agent} passed it (${posted}): ${list(v.changed)}. Run ${run} again.`;
  if (v.reason === "commit-missing") return `${gate}: ${agent} passed commit ${short(v.at)}, which is no longer in the branch's history (force-pushed?). Run ${run} again.`;
  if (v.reason === "agent-statuses-unread") return `${gate}: the ${v.context} statuses could not be read from GitHub, so ${agent}'s status was not checked. Sign in with \`gh auth login\`, then run it again.`;
  return `Waiting for ${agent}: run ${run}. Only its ${v.context} status passes this gate (.github/${v.gate}-reviewers holds only "agent").`;
}

// The message for a verdict, in the words CI and the commands share.
export function explain(v) {
  const names = v.reviewers?.length ? v.reviewers.join(", ") : "";
  const file = `.github/${v.gate}-reviewers`;
  if (v.ok && v.reason === "not-needed") return `${v.gate === "qc" ? "QC" : "Code review"} gate: not needed (the PR changes no code).`;
  if (v.agent) return explainAgent(v);
  if (v.ok && v.reason === "covered-by-qc") return `Code review gate: passed by ${v.by}'s approval at ${short(v.at)}, which passes the QC gate too: .github/code-reviewers names nobody else but the PR's author.`;
  if (v.ok && v.reason === "one-approval") return `${v.gate === "qc" ? "QC" : "Code review"} gate: passed by ${v.by}'s approval at ${short(v.at)}, which passes both gates: the project allows one approval for both (.github/review-gates).`;
  if (v.ok && v.reason === "self-reviewed") return `Code review gate: self-reviewed by ${v.by} ("${v.why}"), with review-pr's pre-review at ${short(v.at)} still covering the code.`;
  if (v.ok) return `${v.gate === "qc" ? "QC" : "Code review"} gate: passed by ${v.by}'s approval at ${short(v.at)}.`;
  if (v.reason === "no-reviewers") return `${file} lists nobody, and every PR that changes code needs ${v.gate === "qc" ? "a QC approval" : "a code review"}: add their GitHub usernames.${BYPASS}`;
  // Self-review (the code review gate on a small team).
  const again = "Run /dirox-ticket:review-pr on this PR, fix its findings and post its comment; the \"Self-reviewed:\" line then counts.";
  if (v.reason === "self-review-no-reason") return 'The "Self-reviewed:" line gives no reason: write "Self-reviewed: <why nobody else can review the code>".';
  if (v.reason === "self-review-no-comments") return `The PR description says "Self-reviewed:", but the PR's comments were not read, so review-pr's pre-review could not be checked (gh pr view <n> --json reviews,author,body,comments).`;
  if (v.reason === "self-review-no-pre-review") return `The PR description says "Self-reviewed:", but review-pr's pre-review is not on the PR. ${again}`;
  if (v.reason === "self-review-commit-missing") return `review-pr's pre-review names commit ${short(v.at)}, which is no longer in the branch's history (force-pushed?). ${again}`;
  if (v.reason === "self-review-code-changed") return `The code changed since review-pr's pre-review (at ${short(v.at)}): ${list(v.changed)}. ${again}`;
  const ignored = v.selfReviewIgnored?.length ? ` The "Self-reviewed:" line does not count: .github/code-reviewers names someone other than the author (${v.selfReviewIgnored.join(", ")}).` : "";
  if (v.reason === "same-person") {
    return `${v.by}'s approval already passes the ${v.other === "qc" ? "QC" : v.other} gate, and one person passes one gate per PR: ${v.gate === "code" ? "the code review" : `the ${v.gate} gate`} needs someone else from ${file} (${names}).${ignored}`;
  }
  // One approval for both gates: a request for changes from the gate's own list holds it.
  if (v.reason === "changes-requested") return `${v.gate === "qc" ? "QC gate" : "Code review gate"}: ${v.by} (${file}) requested changes at ${short(v.at)}, so no approval from the other list passes it: ${v.by} looks at the PR again and approves it (or their review is dismissed).${ignored}`;
  // One approval for both gates: whoever approved, one new approval from either list passes both.
  const one = `one approval from ${names}, not the PR's author, passes both gates (.github/review-gates allows one approval for both)`;
  if (v.oneApproval && v.reason === "commit-missing") return `${v.by} approved commit ${short(v.at)}, which is no longer in the branch's history (force-pushed?). A new ${one}.${ignored}`;
  if (v.oneApproval && v.reason === "code-changed") return `The code changed since ${v.by} approved (at ${short(v.at)}): ${list(v.changed)}. They look at that diff and re-approve: ${one}.${ignored}`;
  const who = v.gate === "qc" ? "QC" : "the code reviewer";
  if (v.reason === "commit-missing") return `${v.by} approved commit ${short(v.at)}, which is no longer in the branch's history (force-pushed?). ${v.gate === "qc" ? "QC looks" : "A code reviewer looks"} at the PR again and re-approves.${ignored}`;
  if (v.reason === "code-changed") {
    return `The code changed since ${v.gate === "qc" ? "QC" : "the code review"} approved (${v.by}, at ${short(v.at)}): ${list(v.changed)}. ${v.gate === "qc" ? "QC looks at that diff and re-approves; they re-run cases only if behaviour they tested changed." : `${who[0].toUpperCase()}${who.slice(1)} looks at that diff and re-approves.`}${ignored}`;
  }
  if (v.gate === "qc" && v.author && v.reviewers.length && v.reviewers.every((x) => x.toLowerCase() === v.author.toLowerCase())) {
    return `Waiting for QC, which can never come: ${file} names nobody but the PR's author (${v.author}), whose own approval never counts. List someone else in it on the base branch.${BYPASS}`;
  }
  if (v.oneApproval) return `${v.gate === "qc" ? "Waiting for QC" : "Waiting for a code review"}: ${one}.${ignored}`;
  if (v.gate === "qc") return `Waiting for QC: a QC reviewer (${names}) tests the PR's build and approves it.`;
  return `Waiting for a code review: a code reviewer (${names}), not the PR's author, approves the PR.${ignored}`;
}

// A gh run: {exit, out, err}, exit null when it did not run. Tests answer it from DIROX_FACTS_TOOLS (see the header).
function gh(args) {
  if (process.env.DIROX_FACTS_TOOLS) {
    let fake = {};
    try { fake = JSON.parse(fs.readFileSync(process.env.DIROX_FACTS_TOOLS, "utf8")); } catch { /* no answers */ }
    const hit = fake[["gh", ...args].join(" ")];
    return hit ? { exit: hit.exit ?? 0, out: hit.stdout || "", err: hit.stderr || "" } : { exit: null, out: "", err: "gh: not installed" };
  }
  const r = spawnSync("gh", args, { encoding: "utf8", timeout: 30000, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  return { exit: r.error ? null : r.status, out: r.stdout || "", err: r.stderr || r.error?.message || "" };
}

// The agents' statuses read with gh along statusCommits, stopping for each context at the first commit
// that has one, each with its commit as sha. A commit GitHub does not know (404 or 422: a local commit
// not pushed) has none and the walk goes on; null on any other failure (not installed, not signed in,
// no GitHub remote, no network, a server error).
function readStatuses(contexts, base, head) {
  const out = [];
  const left = new Set(contexts);
  for (const sha of statusCommits(base, head)) {
    if (!left.size) break;
    const r = gh(["api", `repos/{owner}/{repo}/commits/${sha}/statuses?per_page=100`]);
    if (r.exit !== 0 && /\bHTTP (404|422)\b/.test(r.err)) continue;
    let page = null;
    try { page = r.exit === 0 ? JSON.parse(r.out) : null; } catch { /* not JSON */ }
    if (!Array.isArray(page)) return null;
    const here = page.filter((s) => left.has(s.context));
    out.push(...here.map((s) => ({ ...s, sha })));
    for (const s of here) left.delete(s.context);
  }
  return out;
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const usage = () => {
    console.error("usage: gh pr view <n> --json reviews,author,body,comments | approval.mjs --gate qc|code|all --base <base ref> [--head HEAD] [--key PROJ-123]\n       (stdin may add \"statuses\": the agents' commit statuses; else an agent-held gate reads them with gh)\n       approval.mjs --code-files --base <base ref> [--head HEAD]");
    process.exit(2);
  };
  const base = opt("base");
  const head = opt("head", "HEAD");
  if (!base) usage();
  if (!exists(base) || !exists(head)) { console.error(`approval: ${exists(base) ? head : base} is not a commit here (git fetch?)`); process.exit(2); }
  if (args.includes("--code-files")) {
    console.log(JSON.stringify(codeFiles(base, head)));
    process.exit(0);
  }
  const gate = opt("gate");
  if (![...GATES, "all"].includes(gate)) usage();
  let input = "";
  try { input = fs.readFileSync(0, "utf8"); } catch { /* no stdin */ }
  let pr;
  try { const j = JSON.parse(input || "{}"); pr = Array.isArray(j) ? { reviews: j } : j; } catch { console.error("approval: stdin is not the JSON of `gh pr view --json reviews,author,body,comments`"); process.exit(2); }
  const branch = (tryGit("branch", "--show-current") || "").trim();
  const key = (opt("key") || ((branch.match(/[A-Z][A-Z0-9]*-\d+/i) || [""])[0])).toUpperCase();
  const gates = gate === "all" ? GATES : [gate];
  // Statuses on stdin are used as they are; else read with gh, only for an agent-held gate that is needed.
  let statuses = Array.isArray(pr.statuses) ? pr.statuses : null;
  const held = gates.filter((g) => agentOnly(readReviewers(g, base)));
  if (!statuses && held.length && codeFiles(base, head).length) statuses = readStatuses(held.map((g) => AGENT_CONTEXT[g]), base, head);
  const verdicts = checkGates({ reviews: pr.reviews, author: pr.author?.login, base, head, key, gates, body: pr.body, comments: pr.comments, statuses, number: pr.number })
    .map((v) => ({
      gate: v.gate, needed: v.needed, ok: v.ok, reason: v.reason, by: v.by || "", at: v.at || "", changed: v.changed, reviewers: v.reviewers,
      ...(v.agent ? { agent: true, context: v.context, description: v.description || "" } : {}), message: explain(v),
    }));
  const ok = verdicts.every((v) => v.ok);
  console.log(JSON.stringify(gate === "all" ? { ok, gates: verdicts } : verdicts[0], null, 2));
  process.exit(ok ? 0 : 1);
}
