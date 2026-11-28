---
name: rfc-create
description: Step 1 of the delivery pipeline. Works with the user to turn a task description into an RFC in rfcs/<task-id>.md (BDD use cases with ids, invariants, observability, catalog changes) and commits it on branch rfc/<task-id>. Use when the user wants to start a new task, write or refine an RFC, or runs /rfc-create <task-id>.
argument-hint: <task-id> [task description]
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git rev-parse:*)
disable-model-invocation: true
---

# Create an RFC for a task

You are running step 1 of the pipeline **rfc → event → test → feature → check**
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
- Earlier RFCs in `rfcs/` and ADRs in `events/adrs/` that touch the same area.
- The event catalog in `events/`: domains, services, events, commands, queries,
  channels, flows and their `sends` / `receives` relations. This is the source of truth
  for the current architecture.
- `docs/observability-conventions.md` and the rules in `.claude/rules/` and
  `docs/review-rules.md`.
- `tests/` and `source/` only to understand what exists today.

## Step 3. Work out the RFC with the user

Run a short, focused dialogue. Ask questions in small batches (at most 3–5 at a time),
prefer concrete options over open questions, and propose a default when you have one.
Cover at least:

- **Problem and goal**: why the change is needed, what "done" looks like.
- **Scope**: what is in, what is explicitly out.
- **Use cases**: actors, what they want, the happy path and the failure / edge cases.
- **Domain impact**: which domains, services and flows change; new or changed events,
  commands, queries, channels; who produces and who consumes each message.
- **Contracts**: payload fields, types, required/optional, versioning and backwards
  compatibility.
- **Invariants and lifecycle**: what must always hold, which states an entity goes through.
- **Observability**: how an operator would see each scenario in logs, traces and metrics.
- **Rollout**: migration, feature flags, monitoring, open risks.

Stop asking when the RFC can be implemented without guessing. Record anything that is
still undecided under *Open questions* rather than inventing an answer.

## Step 4. Write the RFC

Create or update `rfcs/<task-id>.md` from `rfcs/TEMPLATE.md`. Keep every section of the
template. Later pipeline steps read these sections, so make them precise:

- **Use cases (BDD)**: each use case gets an id `UC-<task-id>-NN` and a user story; each
  scenario gets an id `UC-<task-id>-NN.M`, a Gherkin tag `@UC-<task-id>-NN.M`, and
  Given / When / Then steps written in domain language, with concrete example values.
  Cover the happy path and every failure / edge case discussed. Ids are stable: when you
  refine an existing RFC, never renumber, only add new ids or mark old ones as removed.
- **Invariants and models**: invariants with ids `INV-<task-id>-NN` (the basis for
  property-based tests) and, if the change has a lifecycle, a state diagram with
  transitions and guards (the basis for model-based tests).
- **Event catalog changes**: resources to add, change or deprecate, each with type, id,
  version, owner, producer(s), consumer(s), schema fields, and the flows that change.
- **Observability**: for every scenario id, the required logs, spans and metric changes,
  following `docs/observability-conventions.md`. A change to a catalog flow must show up
  in metrics.
- **Implementation plan**: the code changes per service, in order.

Set `status: draft` in the frontmatter. Show the user the full RFC and apply their
edits until they say it is ready, then set `status: accepted`.

## Step 5. Commit

1. `git add rfcs/<task-id>.md` (plus any RFC index you updated).
2. Commit with the message `rfc(<task-id>): <short title>`.
3. Do not push unless the user asks.

## Finish

Tell the user:

- the branch name (`rfc/<task-id>`) and the RFC path;
- the list of use case and scenario ids;
- any open questions that remain;
- the next step: `/events-from-rfc <task-id>`.
