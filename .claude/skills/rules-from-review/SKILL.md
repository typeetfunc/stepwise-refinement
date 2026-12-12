---
name: rules-from-review
description: Step 5 (post-review) of the delivery pipeline. Collects all review comments for a task, distils them into repository rules, and for each rule either automates it with a checking tool (linter, Semgrep, CodeQL, dependency-cruiser, code-maat, Glean, fitness functions, ...) or records it as an agent rule. Works on branch check/<task-id> created from feature/<task-id>. Use when the user runs /rules-from-review <task-id> or asks to turn review feedback into rules or checks.
argument-hint: <task-id> [PR number(s) or path to exported review comments]
allowed-tools: Read, Write, Edit, Glob, Grep, Skill, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(git remote:*), Bash(gh pr list:*), Bash(gh pr view:*), Bash(gh api:*), Bash(tea:*), Bash(glab:*), Bash(curl:*), Bash(node scripts/forgejo/forgejo.mjs:*), Bash(npm:*), Bash(npx:*)
disable-model-invocation: true
---

# Turn review feedback into repository rules

You are running step 5, the post-review step, of the pipeline
**rfc → event → test → feature → check**. The task's branches have been reviewed.
Your job is to learn from that review so the same remarks never have to be made again:
every recurring or generalisable remark becomes a **rule**, and every rule is enforced
either **by a tool** (preferred) or, when that is not possible, **by an agent rule** that
Claude reads on every future task.

## Input

Arguments: `$ARGUMENTS`

- The first token is the task id, `<task-id>`. If it is missing, ask for it and stop.
- Optional extra tokens: PR numbers, PR URLs, or a path to a file with exported review
  comments. If none are given, find the sources yourself (Step 1).

## Inputs

Load only the files below. *Reference* files are the rules of the pipeline, the same for
every task: follow them as constraints. *Working* files are this task's material: transform
them. Read the sections named, not whole files, and do not open other files unless one of
these points to them or the user asks; if you need more, say which file and why.

| File | Kind | What to read |
|------|------|--------------|
| `references/check-classes.md` | reference | all |
| `.pipeline/config.yml` | reference | `review`, `checks` |
| `docs/review-rules.md`, `.claude/rules/` | reference | all: existing rules, to update instead of duplicating |
| `.pipeline/review/<task-id>.json` | working | the normalised review comments (Step 1) |
| `.pipeline/review/<task-id>.human-edits.json` | working | the human edits on the step branches (Step 1) |
| Diffs of the task's branches | working | only the hunks a comment or an edit points at |

## Step 1. Collect the review comments

Collect comments from **all** branches of the task: `rfc/<task-id>`, `event/<task-id>`,
`test/<task-id>`, `feature/<task-id>`.

The source of review comments is **pluggable**. Read `review.provider` from
`.pipeline/config.yml` (written by `/pipeline-init`); if it is missing, detect it from
`git remote -v` or ask the user. Every provider must produce the same normalised list,
saved to `.pipeline/review/<task-id>.json` (git-ignored):

```json
[
  {
    "provider": "github | forgejo | gitlab | file",
    "pr": 12, "branch": "feature/BNPL-123", "url": "...",
    "id": "comment id", "thread": "thread / review id",
    "author": "login", "created": "ISO date",
    "kind": "inline | review | conversation",
    "file": "source/limits/reserve.ts", "line": 42, "diffHunk": "...",
    "body": "...", "resolved": false
  }
]
```

Providers:

- **Custom adapter (preferred when present).** If `.pipeline/config.yml` sets
  `review.command` (for example a script added by the Forgejo integration), run it as
  `<command> <task-id>` and read the normalised JSON it prints or writes. Do not
  re-implement what the adapter already does.
- **github** — find the PRs:
  `gh pr list --state all --search "<task-id>" --json number,title,headRefName,url`,
  keep those whose head branch is one of the four above (or that the user named), then
  fetch for each PR:
  inline comments `gh api repos/{owner}/{repo}/pulls/<n>/comments --paginate`,
  review summaries `gh api repos/{owner}/{repo}/pulls/<n>/reviews --paginate`,
  conversation comments `gh api repos/{owner}/{repo}/issues/<n>/comments --paginate`.
- **forgejo** (also Gitea) — base URL and repository from `review.url` / `review.repo`,
  token from the environment variable named in `review.tokenEnv`. Use the `tea` CLI if
  installed, otherwise the REST API (`/api/v1`):
  list PRs `GET /repos/{owner}/{repo}/pulls?state=all`, reviews
  `GET /repos/{owner}/{repo}/pulls/{index}/reviews`, inline comments of a review
  `GET /repos/{owner}/{repo}/pulls/{index}/reviews/{id}/comments`, conversation comments
  `GET /repos/{owner}/{repo}/issues/{index}/comments`.
- **gitlab** — `glab` CLI or the merge request discussions API.
- **file** — the path given in the arguments or in `review.file`: any export (JSON,
  Markdown, pasted text); normalise it yourself.

If no source is available, ask the user to paste the comments. Do not invent review
feedback.

**Human edits at the review gates (always, in addition to the provider).** A reviewer who
fixes a step's output by hand gives the same signal as a comment, only without words. Run
`node scripts/human-edits.mjs <task-id> --out .pipeline/review/<task-id>.human-edits.json`.
It lists every non-merge commit on a step branch that is not the agent's (agent commits
carry the trailer `Pipeline-Step: <step>`), one entry per changed file, in the same
normalised format with `kind: "edit"`, the `step` and the diff in `diffHunk`. Use the commit
message and the diff as the remark. Commits that only merge an upstream fix forward are
not edits and are already skipped.

Drop noise: bot status messages, "LGTM", thanks, questions that were only answered and led
to no change. Keep remarks that asked for a change or stated a preference.

Show the user how many comments and how many human edits you collected per branch before
moving on (the edit counts per step are the summary `human-edits.mjs` prints). Keep the
comment ids: the registry links every rule to the comments it came from, and an adapter
that supports it can later reply to or resolve those comments.

## Step 2. Distil the rules

1. Group comments and edits that express the same concern (even if worded differently or
   on different files). An edit is usually its own bad / good example.
2. For each group write **one rule**: a short imperative statement that is general enough
   to apply to future code, plus a *why* (the reviewer's reasoning) and one bad / good
   example taken from the reviewed diff.
3. Skip one-off remarks that only concern this task's business logic; list them separately
   as "not generalised" so the user can override you.
4. When a group shows that a step's **input** was missing or vague (the agent did not know
   something it should have, for example an edit that adds the same kind of RFC section
   every time), the fix belongs in the step itself: its *Inputs* table, its *Verify*
   section, `rfcs/TEMPLATE.md` or a reference file. Fix the source, not only this task's
   output (Step 6).
5. Check `docs/review-rules.md` and `.claude/rules/` for rules that already exist. If an
   existing rule covers the remark, the fact that it was broken again is a signal: either
   the rule is unclear, or it should be automated. Update it instead of adding a duplicate.
6. Give each new rule a stable id: `R-<area>-<nnn>` (for example `R-events-004`).

## Step 3. Decide how each rule is enforced

Read [references/check-classes.md](references/check-classes.md). For every rule decide:

- **Class** — which class of check it belongs to (style, lint, types, contracts,
  architecture, security/dataflow, dependencies, code health/history, tests, docs/process,
  catalog fitness).
- **Automatable?** — `yes`, `partly`, or `no`, using the criteria in the reference:
  the rule must be objective, decidable from the repository's artefacts (code, schemas,
  catalog, git history, config), and checkable with an acceptable false-positive rate.
- **Tool** — pick a tool that fits *this repository's stack*. Detect the stack first
  (`package.json`, `pyproject.toml`, `go.mod`, `pom.xml`/`build.gradle`, `*.csproj`,
  existing linters and CI). Prefer, in this order:
  1. a rule or option in a tool the repository already uses;
  2. a custom rule in such a tool (ESLint `no-restricted-imports`, Semgrep pattern,
     EventCatalog fitness function, dependency-cruiser rule);
  3. a new tool — only if 1 and 2 cannot express the rule.
- For `partly`: automate the detectable part and write an agent rule for the rest.

Present the result as a table to the user:

| Id | Rule | Class | Automatable | Enforcement (tool + where) | Source comments |
|----|------|-------|-------------|----------------------------|-----------------|

Wait for the user's confirmation. Explicitly list every **new dependency or tool** you plan
to install and every **CI change**, and get a yes for those.

## Step 4. Create the branch

- If `check/<task-id>` already exists, switch to it and merge `feature/<task-id>` into it,
  asking before resolving conflicts.
- Otherwise: `git switch -c check/<task-id> feature/<task-id>`.

## Step 5. Implement automated checks

For every rule with `yes` or `partly`:

1. Install the tool if needed, pinned to an exact version, as a dev dependency of the
   right package (root, `events/`, a service in `source/`).
2. Add the configuration (the rule itself), with a comment that references the rule id.
3. Wire it in so it runs **without anyone remembering to**:
   - a script in the relevant `package.json` (or Makefile / task runner), and the
     aggregate `check` script that runs all checks;
   - the pre-commit hook if the repository has one (husky, lefthook, pre-commit);
   - CI if the repository has a pipeline (`.github/workflows/`, `.gitlab-ci.yml`, ...).
     If there is no CI yet, add the command to `docs/review-rules.md` and tell the user.
4. **Prove the check works:** run it on the current code. Then confirm it actually catches
   the problem: temporarily reintroduce the bad example from the review (or point it at
   the commit before the fix) and show that the check fails. Revert the temporary change.
5. If the check finds existing violations:
   - in code of this task: fix them on this branch;
   - in older code: do not mass-rewrite. Use the tool's baseline / warning mode, or scope
     the rule to new code, and ask the user how to proceed.

## Step 6. Write agent rules

For every rule with `no` (and the manual part of `partly`):

- Write it to `.claude/rules/<area>.md` (create the file if needed; `<area>` is for
  example `rfcs`, `events`, `tests`, `source`, `general`). Claude Code loads these files
  as project memory. If a rule applies only to some paths, scope it with a `paths:` list
  in the file's frontmatter.
- Each rule: the id, the imperative statement, the *why*, a bad / good example. Keep it
  short; an agent must be able to act on it without reading the review.
- If the rule changes how a pipeline step should work (for example "every RFC must list
  invariants"), also update that step's `SKILL.md` or `rfcs/TEMPLATE.md`, and say so.

## Step 7. Update the rule registry

Keep `docs/review-rules.md` as the single list of all rules. Create it if missing. One row
per rule:

| Id | Rule | Class | Enforcement | Where | Added in |
|----|------|-------|-------------|-------|----------|
| R-events-004 | Every event has a JSON Schema with `required` fields | catalog fitness | automated | `events/fitness/events-have-required-fields.fitness.ts` | `<task-id>` |
| R-source-011 | Domain errors are not swallowed in consumers | — | agent rule | `.claude/rules/source.md` | `<task-id>` |

Also list the "not generalised" remarks from Step 2 under a short section for this task.

## Verify against the layers above

- `npm run check` passes; it runs `npm run verify`, which checks every layer of every task
  merged so far.
- Every new automated check was shown to catch the original problem (Step 5.4).
- Every comment and every human edit in the collected list is covered by a rule, by a
  change to a step's contract, or listed as "not generalised".

## Step 8. Verify and commit

1. Run the full aggregate check (`npm run check` or equivalent) and the existing
   pipeline checks (`npm run lint` and `npm run fitness` in `events/`, tests). Everything
   must pass.
2. `git add` the changed config, scripts, CI, rules and `docs/review-rules.md`.
3. Commit with the message `chore(<task-id>): rules from review` and list the rule ids in
   the body. End the commit message with the trailer `Pipeline-Step: check`
   (`git commit --trailer "Pipeline-Step: check"`): `scripts/human-edits.mjs` uses it to tell
   the agent's commits from human edits.
4. Do not push unless the user asks.

## Finish

Tell the user:

- the branch (`check/<task-id>`);
- how many comments and human edits were collected per step and how many rules came out
  of them;
- which rules are now automated (tool, command) and proven to catch the original problem;
- which rules became agent rules and where they are;
- any new dependencies, CI changes, baselines or open decisions.

## Reply on the review (if the adapter supports it)

After the commit, offer to answer each source comment with the rule it became, so the
reviewer sees the outcome where they left the remark. Show the replies first and post only
on the user's yes. For the Forgejo adapter (`scripts/forgejo/forgejo.mjs`, see
`docs/forgejo.md`), with the `pr` and `id` from `.pipeline/review/<task-id>.json`:

`node scripts/forgejo/forgejo.mjs reply <pr> <id> "Rule R-...: <statement>. Enforced by <tool/where>."`

Inline comments get the reply in their own thread; review summaries and conversation
comments get a quoting comment on the merge request. Replies are posted as the bot user.
Not-generalised remarks get a short note saying why no rule was made.

## Stack specifics (generated by /pipeline-init)

Installed check tools (root `package.json`, aggregated by `npm run check`):

| Tool | Config | Use for rules about |
|------|--------|---------------------|
| TypeScript `tsc` (strict, `noUncheckedIndexedAccess`) | `tsconfig.json` | types |
| ESLint 10 + typescript-eslint | `eslint.config.mjs` | code patterns (`no-restricted-syntax`, `no-restricted-imports`, custom rules) |
| Prettier 3 | `.prettierrc.json` | formatting |
| dependency-cruiser 18 | `.dependency-cruiser.cjs` | layering, workflow determinism, forbidden imports |
| EventCatalog linter + fitness | `events/`, `events/fitness/*.fitness.ts` | catalog rules |
| Traceability | `scripts/traceability.mjs` | RFC id coverage by tests |
| Cross-layer verify | `scripts/verify-layers.mjs`, `scripts/lib/pipeline.mjs` | agreement between RFC, catalog, tests and code |
| StrykerJS | `stryker.config.mjs` | test strength |

Not installed yet (add when a rule needs them): Semgrep, gitleaks, knip, CodeQL.
Review provider: Forgejo, adapter `node scripts/forgejo/forgejo.mjs review-comments <task-id>`
(see `docs/forgejo.md`). CI: none, so checks run through `npm run check` locally.
