---
name: tests-from-events
description: Step 3 of the delivery pipeline. Creates branch test/<task-id> from event/<task-id> and adds or updates integration tests in tests/ so they cover the RFC and the event catalog changes. Use when the user runs /tests-from-events <task-id> or asks to write integration tests for a pipeline task.
argument-hint: <task-id>
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(npm:*), Bash(npx:*)
disable-model-invocation: true
---

# Write integration tests for a task

You are running step 3 of the pipeline **rfc → event → test → feature**.
Your job is to make the integration tests in `tests/` describe the behaviour the RFC asks
for, using the contracts from the event catalog. Do not change `source/` or `events/`
in this step. It is expected that new tests fail until step 4 implements the code.

## Input

Arguments: `$ARGUMENTS`. The first token is the task id, `<task-id>`.
If it is missing, ask for it and stop.

## Step 1. Gather the inputs

1. Run `git status`. If there are uncommitted changes, ask the user how to proceed.
2. Check that branch `event/<task-id>` exists. If not, tell the user to run
   `/events-from-rfc <task-id>` first and stop.
3. Read the RFC: `rfcs/<task-id>.md` on `event/<task-id>`. The sections
   *Integration test plan* and *Event catalog changes* are your main input.
4. See what changed in the catalog: `git diff --stat rfc/<task-id>...event/<task-id> -- events/`
   and read the changed `index.mdx` and `schema.json` files. These schemas are the
   contracts the tests must check.

## Step 2. Create the branch

- If `test/<task-id>` already exists, switch to it and merge `event/<task-id>` into it,
  asking before resolving any conflicts.
- Otherwise: `git switch -c test/<task-id> event/<task-id>`.

## Step 3. Learn the test setup

Read `tests/README.md` and the existing tests to learn the stack, folder layout, helpers,
fixtures and how tests are run. Follow those conventions exactly.

If `tests/` has no test setup yet, propose one that fits `source/` (language, test runner,
how services and the message broker are started, for example with Testcontainers or
docker compose), explain it in a few lines and wait for the user's agreement before
creating it. Document the agreed setup and the run command in `tests/README.md`.

## Step 4. Write the tests

For every scenario in the RFC *Integration test plan*:

- Write one test (or one parametrised group) named after the scenario, with a comment
  that references `<task-id>`.
- Drive the system through its public interface: send the command / call the API, then
  assert on the events published to the channel described in the catalog (address,
  message name and version).
- Validate message payloads against the JSON Schemas from `events/` (load them from the
  catalog files instead of copying them), so the tests break if code and catalog drift.
- Cover the negative and edge cases from the RFC: invalid input, missing data, retries,
  duplicates / idempotency, ordering.
- Update or remove existing tests that contradict the new behaviour, and say so.

If an RFC scenario cannot be tested as written, ask the user instead of skipping it.

## Step 5. Run the tests

Run the integration test command from `tests/README.md`. Confirm that:

- the tests compile / load;
- existing unaffected tests still pass;
- new tests fail only because the feature is not implemented yet (not because of
  mistakes in the tests).

## Step 6. Commit

1. `git add tests/`
2. Commit with the message `test(<task-id>): <short summary>`.
3. Do not push unless the user asks.

## Finish

Tell the user the branch (`test/<task-id>`), the scenarios covered (mapped to the RFC
test plan), which tests currently fail and why, and the next step:
`/feature-from-tests <task-id>`.
