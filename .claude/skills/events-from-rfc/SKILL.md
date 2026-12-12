---
name: events-from-rfc
description: Step 2 of the delivery pipeline. Reads the RFC added on branch rfc/<task-id>, creates branch event/<task-id> from it, records the RFC as an ADR in the EventCatalog and updates the catalog in events/ (domains, services, events, commands, queries, channels, flows, schemas). Use when the user runs /events-from-rfc <task-id> or asks to apply an RFC to the event catalog.
argument-hint: <task-id>
allowed-tools: Read, Write, Edit, Glob, Grep, Skill, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(npm install:*), Bash(npm ci:*), Bash(npm run lint:*), Bash(npm run fitness:*), Bash(npm run build:*)
disable-model-invocation: true
---

# Apply an RFC to the event catalog

You are running step 2 of the pipeline **rfc → event → test → feature → check**.
Your job is to turn the RFC for one task into changes in the EventCatalog that lives
in `events/`, on a new branch, and to record the RFC itself in the catalog as an ADR so
every decision is tracked next to the resources it affects. Do not change `tests/` or
`source/` in this step.

## Input

Arguments: `$ARGUMENTS`. The first token is the task id, `<task-id>`.
If it is missing, ask for it and stop.

## Inputs

Load only the files below. *Reference* files are the rules of the pipeline, the same for
every task: follow them as constraints. *Working* files are this task's material: transform
them. Read the sections named, not whole files, and do not open other files unless one of
these points to them or the user asks; if you need more, say which file and why.

| File | Kind | What to read |
|------|------|--------------|
| `.claude/skills/catalog-documentation-creator/SKILL.md` and its `references/<type>.md` | reference | only the resource types you change |
| `events/AGENTS.md` and the bundled docs in `events/node_modules/@eventcatalog/core/dist/docs/` | reference | the pages for the resource types you change |
| `.claude/rules/`, `docs/review-rules.md` | reference | rules for `events` and `general` |
| `rfcs/<task-id>.md` on `rfc/<task-id>` | working | *Summary*, *Use cases* (ids and titles), *Invariants and models*, *Event catalog changes*, *Observability* (flow metrics) |
| Catalog pages the RFC names in `events/` | working | the pages you add, change or deprecate, and the flows and domains that reference them |

## Step 1. Find the RFC

1. Run `git status`. If there are uncommitted changes, ask the user how to proceed
   (never stash or discard them yourself).
2. Check that branch `rfc/<task-id>` exists. If it does not, tell the user to run
   `/rfc-create <task-id>` first and stop.
3. Run `npm run pipeline:status -- <task-id>`. If an earlier step is out of date (it has
   not merged the branch before it, or its ADR or tests lack RFC ids), tell the user and
   suggest re-running that step first.
4. See what the RFC branch added compared with its base:
   `git diff --name-status main...rfc/<task-id> -- rfcs/`
   and read every added or changed RFC file with `git show rfc/<task-id>:<path>`.
   Normally this is `rfcs/<task-id>.md`.
5. If the RFC `status` is not `accepted`, or it has open questions that affect the
   catalog, list them and ask the user whether to continue.

## Step 2. Create the branch

- If `event/<task-id>` already exists, switch to it and bring it up to date with the RFC
  branch (`git merge rfc/<task-id>`), asking before resolving any conflicts.
- Otherwise: `git switch -c event/<task-id> rfc/<task-id>`.

## Step 3. Plan the catalog changes

1. Read `events/AGENTS.md` and follow it. If `events/node_modules` is missing, run
   `npm install` in `events/` so the bundled docs in
   `events/node_modules/@eventcatalog/core/dist/docs/` are available.
2. Read the current catalog structure in `events/` (this catalog is **nested**:
   `domains/<Domain>/services/<Service>/{events,commands,queries}/<Message>/`).
3. From the RFC sections *Event catalog changes*, *Use cases* and *Invariants and models*
   build a short plan: for each resource, the action (add / change / deprecate), its
   path, version change, owners, `sends` / `receives` updates, schema changes, and the
   flows that change.
4. Versioning rules: a new resource starts at `0.0.1`. A backwards compatible change to an
   existing message bumps the minor or patch version; a breaking change bumps the major
   version and keeps the previous version in `versioned/` as EventCatalog expects.
   If the RFC is unclear about compatibility, ask.
5. Show the plan to the user and wait for confirmation before writing files.

## Step 4. Record the RFC as an ADR

Every RFC becomes an ADR in the catalog, so decisions are versioned and appear on the
pages of the resources they affect. Follow `references/adrs.md` of the
**catalog-documentation-creator** skill.

- Path: `events/adrs/<task-id>/index.mdx` (or nested under the domain,
  `events/domains/<Domain>/adrs/<task-id>/index.mdx`, if the decision only concerns one
  domain; keep one convention per catalog).
- Frontmatter:
  - `id: <task-id>` (lowercase kebab-case if the catalog requires it), `name: "<task-id>: <RFC title>"`;
  - `version`: `1.0.0` for a new ADR; bump it when the RFC for the same task is revised,
    moving the previous version to `versioned/<version>/`;
  - `summary`: the RFC summary in one or two sentences;
  - `status`: RFC `accepted` → `accepted`, `draft` → `proposed`, `rejected` → `rejected`,
    `superseded` → `superseded` (with `supersededBy`);
  - `date`: the RFC acceptance date;
  - `owners` / `decisionMakers`: the owning team (`bnpl-platform` unless the RFC says
    otherwise);
  - `appliesTo`: every domain, service, message, channel and flow from *Event catalog
    changes*;
  - `related` / `supersedes` / `amends`: earlier ADRs the RFC refers to;
  - `x-rfc: rfcs/<task-id>.md` and `x-use-cases: [UC-<task-id>-01, ...]` for traceability.
- Body: `## Context`, `## Decision`, `## Consequences` condensed from the RFC, then a
  `## Use cases` section with the scenario ids and titles, and a link to the full RFC.
- Add `<ADRTable />` to the affected domain page once, if it is not there yet.

## Step 5. Write the catalog changes

Use the official EventCatalog skill **catalog-documentation-creator** (installed in
`.claude/skills/catalog-documentation-creator/`) for file layout, frontmatter and
schemas. The catalog already exists at `events/`, so skip its "create a new catalog"
step. Keep the style of the existing files (language of summaries, `<NodeGraph />`,
`<Schema file="schema.json" />`, `owners: [bnpl-platform]`, channel references).

- Every message must have an owner and a producer (`sends`), and consumers must list it
  in `receives`.
- If the RFC changes a business flow, update or add the EventCatalog **flow** (see
  `references/flows.md`), with steps referencing the messages and the scenario ids.
  Flow ids and step names are used for metric labels (`docs/observability-conventions.md`),
  so keep them stable.
- If the RFC adds an architecture rule, you may add a fitness function using the
  official **fitness-functions** skill.

## Step 6. Validate

Run in `events/`:

- `npm run lint`
- `npm run fitness`
- `npm run build` if the user wants a full check (it is slow)

Fix any errors you introduced. Report warnings to the user. Then run the checks in
*Verify* below.

## Verify against the layers above

The catalog must agree with the RFC it refines:

- `npm run lint` and `npm run fitness` in `events/` pass (Step 6).
- `npm run verify -- <task-id> --stage event` passes: the ADR with `x-rfc: rfcs/<task-id>.md`
  exists, its `x-use-cases` equal the RFC's use case ids, and every resource in
  *Event catalog changes* exists at the RFC's version and is listed in the ADR's `appliesTo`.
- By reading: every flow step the RFC describes is in the catalog flow, and the catalog
  has no change the RFC does not list.

## Step 7. Commit

1. `git add events/`
2. Commit with the message `event(<task-id>): <short summary of catalog changes>`.
   End the commit message with the trailer `Pipeline-Step: event`
   (`git commit --trailer "Pipeline-Step: event"`): `scripts/human-edits.mjs` uses it to tell
   the agent's commits from human edits.
3. Do not push unless the user asks.

## Finish

Tell the user the branch name (`event/<task-id>`), the ADR path and status, the list of
changed resources with their new versions, the lint and fitness results, and the next
step: `/tests-from-events <task-id>`.
