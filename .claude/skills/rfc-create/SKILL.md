---
name: rfc-create
description: Step 1 of the delivery pipeline. Works with the user to turn a task description into an RFC in rfcs/<task-id>.md and commits it on branch rfc/<task-id>. Use when the user wants to start a new task, write or refine an RFC, or runs /rfc-create <task-id>.
argument-hint: <task-id> [task description]
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git rev-parse:*)
disable-model-invocation: true
---

# Create an RFC for a task

You are running step 1 of the pipeline **rfc → event → test → feature**
(see `README.md` in the repository root). Your job is to work *together with the user*
to produce a clear, reviewable RFC for one task, and commit it on its own branch.
Do not change the event catalog, tests or source code in this step.

## Input

Arguments: `$ARGUMENTS`

- The **first token** is the task id (for example `BNPL-123`). Call it `<task-id>`.
  If it is missing, ask the user for it and stop until you have it.
- Everything after the first token, if present, is the task description.
- If there is no description, ask the user to paste it (the ticket text, a link
  you can read, or a few sentences). Do not invent requirements.

Normalise `<task-id>` for branch and file names: keep letters, digits, `-` and `_`,
replace anything else with `-`.

## Step 1. Prepare the branch

1. Run `git status`. If the working tree has uncommitted changes, show them and ask the
   user whether to stop, or to carry on (never stash or discard their changes yourself).
2. Find the base branch: `main` if it exists, otherwise the current default branch.
3. If `rfc/<task-id>` already exists, switch to it and continue refining the existing
   RFC instead of starting over. Otherwise create it from the base branch:
   `git switch -c rfc/<task-id> main`.

## Step 2. Understand the context

Before asking questions, read what already exists so your questions are informed:

- `rfcs/README.md` and `rfcs/TEMPLATE.md` (the RFC format you must follow).
- Earlier RFCs in `rfcs/` that touch the same area.
- The event catalog in `events/` — domains, services, events, commands, queries,
  channels and their `sends` / `receives` relations. This is the source of truth for
  the current architecture.
- `tests/` and `source/` only to understand what exists today.

## Step 3. Work out the RFC with the user

Run a short, focused dialogue. Ask questions in small batches (at most 3–5 at a time),
prefer concrete options over open questions, and propose a default when you have one.
Cover at least:

- **Problem and goal** — why the change is needed, what "done" looks like.
- **Scope** — what is in, what is explicitly out.
- **Domain impact** — which domains and services change; new or changed events,
  commands, queries, channels; who produces and who consumes each message.
- **Contracts** — payload fields, types, required/optional, versioning and backwards
  compatibility (is this a breaking change to an existing schema?).
- **Behaviour and edge cases** — the happy path, failures, retries, idempotency, ordering.
- **Testing** — which integration scenarios prove the change works.
- **Rollout** — migration, feature flags, monitoring, open risks.

Stop asking when the RFC can be implemented without guessing. Record anything that is
still undecided under *Open questions* rather than inventing an answer.

## Step 4. Write the RFC

Create or update `rfcs/<task-id>.md` from `rfcs/TEMPLATE.md`. Keep every section of
the template. The following sections are read by later pipeline steps, so make them
precise and machine-friendly:

- **Event catalog changes** — a list of resources to add, change or deprecate, each with
  type, id, version, owner, producer(s), consumer(s) and the schema fields.
- **Integration test plan** — scenarios written as Given / When / Then.
- **Implementation plan** — the code changes per service, in order.

Set `status: draft` in the frontmatter. Show the user the full RFC and apply their
edits until they say it is ready, then set `status: accepted`.

## Step 5. Commit

1. `git add rfcs/<task-id>.md` (plus any RFC index you updated).
2. Commit with the message `rfc(<task-id>): <short title>`.
3. Do not push unless the user asks.

## Finish

Tell the user:

- the branch name (`rfc/<task-id>`) and the RFC path;
- any open questions that remain;
- the next step: `/events-from-rfc <task-id>`.
