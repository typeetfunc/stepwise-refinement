---
name: feature-from-tests
description: Step 4 of the delivery pipeline. Creates branch feature/<task-id> from test/<task-id> and implements the code changes in source/ until the RFC is satisfied and the integration tests pass. Use when the user runs /feature-from-tests <task-id> or asks to implement a pipeline task.
argument-hint: <task-id>
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(npm:*), Bash(npx:*)
disable-model-invocation: true
---

# Implement a task

You are running step 4 of the pipeline **rfc → event → test → feature → check**.
Your job is to change the code in `source/` so that it does what the RFC describes,
matches the contracts in the event catalog, and makes the integration tests pass.

## Input

Arguments: `$ARGUMENTS`. The first token is the task id, `<task-id>`.
If it is missing, ask for it and stop.

## Step 1. Gather the inputs

1. Run `git status`. If there are uncommitted changes, ask the user how to proceed.
2. Check that branch `test/<task-id>` exists. If not, tell the user to run
   `/tests-from-events <task-id>` first and stop.
3. Read, on `test/<task-id>`:
   - the RFC `rfcs/<task-id>.md`, especially *Implementation plan*;
   - the catalog changes: `git diff rfc/<task-id>...event/<task-id> -- events/`;
   - the new tests: `git diff event/<task-id>...test/<task-id> -- tests/`.

## Step 2. Create the branch

- If `feature/<task-id>` already exists, switch to it and merge `test/<task-id>` into it,
  asking before resolving any conflicts.
- Otherwise: `git switch -c feature/<task-id> test/<task-id>`.

## Step 3. Plan

Read `source/README.md` and the code of the affected services to learn the stack and
conventions. Write a short plan (files to change, in order) based on the RFC
*Implementation plan*, and show it to the user. Wait for confirmation if the plan
differs from the RFC or touches services the RFC does not mention.

## Step 4. Implement

- Follow the existing code style, structure and libraries. Do not add a new dependency
  without asking.
- Producers and consumers must match the catalog exactly: message names, versions,
  channel addresses, payload fields and types from `events/**/schema.json`.
- Handle the failure and edge cases listed in the RFC (validation, retries,
  idempotency, ordering).
- Add or update unit tests next to the code where the project has them.
- **Do not edit the integration tests in `tests/` to make them pass.** If a test looks
  wrong, stop and explain why to the user; a fix belongs on `test/<task-id>`.
- If you find that the RFC or the catalog is wrong or incomplete, stop and tell the user
  rather than silently diverging from it.

## Step 5. Verify

Run the build, linters, unit tests and the integration tests (commands from
`source/README.md` and `tests/README.md`). Iterate until everything passes. Also run
`npm run lint` and `npm run fitness` in `events/` to make sure the catalog still holds.

## Step 6. Commit

1. `git add source/`
2. Commit with the message `feat(<task-id>): <short summary>`.
3. Do not push or open a pull request unless the user asks.

## Finish

Tell the user the branch (`feature/<task-id>`), a summary of the code changes per
service, the test results, anything that deviates from the RFC, and that the branch chain
is ready for review: `rfc/<task-id>` → `event/<task-id>` → `test/<task-id>` →
`feature/<task-id>`. After the review, the next step is `/rules-from-review <task-id>`.
