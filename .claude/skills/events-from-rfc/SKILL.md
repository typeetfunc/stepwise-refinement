---
name: events-from-rfc
description: Step 2 of the delivery pipeline. Reads the RFC added on branch rfc/<task-id>, creates branch event/<task-id> from it and updates the EventCatalog in events/ (domains, services, events, commands, queries, channels, schemas). Use when the user runs /events-from-rfc <task-id> or asks to apply an RFC to the event catalog.
argument-hint: <task-id>
allowed-tools: Read, Write, Edit, Glob, Grep, Skill, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(npm install:*), Bash(npm ci:*), Bash(npm run lint:*), Bash(npm run fitness:*), Bash(npm run build:*)
disable-model-invocation: true
---

# Apply an RFC to the event catalog

You are running step 2 of the pipeline **rfc → event → test → feature**.
Your job is to turn the RFC for one task into changes in the EventCatalog that lives
in `events/`, on a new branch. Do not change `tests/` or `source/` in this step.

## Input

Arguments: `$ARGUMENTS`. The first token is the task id, `<task-id>`.
If it is missing, ask for it and stop.

## Step 1. Find the RFC

1. Run `git status`. If there are uncommitted changes, ask the user how to proceed
   (never stash or discard them yourself).
2. Check that branch `rfc/<task-id>` exists. If it does not, tell the user to run
   `/rfc-create <task-id>` first and stop.
3. See what the RFC branch added compared with its base:
   `git diff --name-status main...rfc/<task-id> -- rfcs/`
   and read every added or changed RFC file with `git show rfc/<task-id>:<path>`.
   Normally this is `rfcs/<task-id>.md`.
4. If the RFC `status` is not `accepted`, or it has open questions that affect the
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
3. From the RFC section *Event catalog changes* (and the rest of the RFC) build a short
   plan: for each resource, the action (add / change / deprecate), its path, version
   change, owners, `sends` / `receives` updates and schema changes.
4. Versioning rules: a new resource starts at `0.0.1`. A backwards compatible change to an
   existing message bumps the minor or patch version; a breaking change bumps the major
   version and keeps the previous version in `versioned/` as EventCatalog expects.
   If the RFC is unclear about compatibility, ask.
5. Show the plan to the user and wait for confirmation before writing files.

## Step 4. Write the catalog changes

Use the official EventCatalog skill **catalog-documentation-creator** (installed in
`.claude/skills/catalog-documentation-creator/`) for file layout, frontmatter and
schemas. The catalog already exists at `events/`, so skip its "create a new catalog"
step. Keep the style of the existing files (language of summaries, `<NodeGraph />`,
`<Schema file="schema.json" />`, `owners: [bnpl-platform]`, channel references).

Every message must have an owner and a producer (`sends`), and consumers must list it in
`receives`. If the RFC adds an architecture rule, you may add a fitness function using
the official **fitness-functions** skill.

## Step 5. Validate

Run in `events/`:

- `npm run lint`
- `npm run fitness`
- `npm run build` if the user wants a full check (it is slow)

Fix any errors you introduced. Report warnings to the user.

## Step 6. Commit

1. `git add events/`
2. Commit with the message `event(<task-id>): <short summary of catalog changes>`.
3. Do not push unless the user asks.

## Finish

Tell the user the branch name (`event/<task-id>`), the list of changed resources with
their new versions, the lint and fitness results, and the next step:
`/tests-from-events <task-id>`.
