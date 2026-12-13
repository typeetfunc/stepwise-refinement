---
name: tests-from-events
description: Step 3 of the delivery pipeline. Creates branch test/<task-id> from event/<task-id> and writes integration tests in tests/ from the RFC - for every BDD scenario id a black-box test (result) and a white-box test (required logs, traces, metrics), plus property-based tests from invariants and model-based tests from state models. Use when the user runs /tests-from-events <task-id> or asks to write tests for a pipeline task.
argument-hint: <task-id>
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(npm:*), Bash(npx:*)
disable-model-invocation: true
---

# Write tests for a task

You are running step 3 of the pipeline **rfc → event → test → feature → check**.
Your job is to turn the RFC and the event catalog into executable tests in `tests/`
before any code is written. Do not change `source/` or `events/` in this step.
New tests are expected to fail until step 4 implements the code.

Guidelines for each kind of test are in
[references/testing-techniques.md](references/testing-techniques.md). Read it before
writing tests.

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
| `references/testing-techniques.md` | reference | all |
| `tests/README.md`, `tests/harness/`, `tests/examples/` | reference | helpers, fixtures, conventions |
| `.pipeline/config.yml` | reference | `tests`, `observability` |
| `docs/observability-conventions.md` | reference | all |
| `.claude/rules/`, `docs/review-rules.md` | reference | rules for `tests` and `general` |
| `rfcs/<task-id>.md` on `event/<task-id>` | working | *Use cases (BDD)*, *Invariants and models*, *Observability*, *Integration test plan* |
| `git diff rfc/<task-id>...event/<task-id> -- events/` | working | changed `index.mdx`, `schema.json`, flows and the ADR |

## Step 1. Gather the inputs

1. Run `git status`. If there are uncommitted changes, ask the user how to proceed.
2. Check that branch `event/<task-id>` exists. If not, tell the user to run
   `/events-from-rfc <task-id>` first and stop.
3. Run `npm run pipeline:status -- <task-id>`. If an earlier step is out of date (it has
   not merged the branch before it, or its ADR or tests lack RFC ids), tell the user and
   suggest re-running that step first.
4. Read the RFC `rfcs/<task-id>.md` on `event/<task-id>`. Your main inputs are:
   - *Use cases (BDD)*: scenario ids `UC-<task-id>-NN.M` with Given / When / Then;
   - *Invariants and models*: invariants `INV-<task-id>-NN` and state models;
   - *Observability*: required logs, spans and metrics per scenario;
   - *Integration test plan*: anything else.
5. Read the catalog changes: `git diff --stat rfc/<task-id>...event/<task-id> -- events/`
   and the changed `index.mdx`, `schema.json`, flow and ADR files. Schemas are the
   contracts the tests must check; flows define the expected span chains and metric labels.
6. Load the reference files from *Inputs* (stack and test tools chosen by
   `/pipeline-init`, conventions, rules).

## Step 2. Create the branch

- If `test/<task-id>` already exists, switch to it and merge `event/<task-id>` into it,
  asking before resolving any conflicts.
- Otherwise: `git switch -c test/<task-id> event/<task-id>`.

## Step 3. Learn the test setup

Read `tests/README.md` and the existing tests to learn the stack, folder layout, helpers,
fixtures, telemetry capture and how tests are run. Follow those conventions exactly.

If the test setup is missing something this task needs (no telemetry capture, no
property-based library, no mutation tool), say what is missing and propose the smallest
addition. If the repository was never initialised, suggest `/pipeline-init` instead of
improvising a stack.

## Step 4. Extract models and properties from the documents

Before writing tests, derive a short **test model** and show it to the user:

1. **Scenarios** — the list of `UC-<task-id>-NN.M` ids from the RFC.
2. **Properties** — from each `INV-<task-id>-NN`, from schema constraints (required
   fields, ranges, enums, formats) and from catalog relations (every published event has
   a consumer listed, versions match). Write each as "for all <inputs>, <property>".
3. **State models** — from the RFC state diagram and from the catalog flow (a flow is a
   state machine: steps are states, messages are transitions). List states, commands,
   guards and the expected events per transition.
4. **Gaps** — scenarios, invariants or transitions that are not testable as written.
   Ask the user about them instead of skipping them.

## Step 5. Write the tests

### 5.1 Two tests per scenario

For **every** scenario id `UC-<task-id>-NN.M` write two tests that share the same Given
/ When setup:

- **Black-box test** (`[UC-<task-id>-NN.M][bb]`): drives the system through its public
  interface (command, API call, incoming event) and asserts only on observable results:
  response, persisted state visible through the API, published messages on the channel
  from the catalog (address, message name, version), with payloads validated against
  the JSON Schemas loaded from `events/` (never copied).
- **White-box observability test** (`[UC-<task-id>-NN.M][obs]`): runs the same scenario
  with telemetry captured and asserts that the logs, spans and metrics listed in the RFC
  *Observability* table were produced: span names, kinds, parent/child links and trace
  context propagation across messages, required attributes, span status on errors;
  metric deltas with the right labels (`service`, `message`, `version`, `flow`, `step`,
  `outcome`); structured log events with required fields and correct levels; no
  personal data in logs or labels.

Name or tag tests with the scenario id so the traceability check can match them, and put
the Gherkin text of the scenario in a comment or use a Gherkin runner if the stack has one.

### 5.2 Property-based tests

For each property from Step 4, write a property-based test with the library from
`.pipeline/config.yml`: define generators for valid domain inputs (and for invalid inputs
where the property is about rejection), keep shrinking working, and fix the seed in CI
output so failures are reproducible. Tag with the invariant id (`[INV-<task-id>-NN]`).

### 5.3 Model-based (stateful) tests

For each state model, write a model-based test: a simple in-test model of the expected
state, a set of commands with preconditions, and after each random command sequence a
check that the system and the model agree and that all invariants hold. Use it for
lifecycles, idempotency (duplicate delivery), ordering and retries.

### 5.4 Make the tests strong enough for mutation testing

Mutation testing runs in step 4 on the implemented code. Write tests now so they would
kill mutants: assert exact values and boundaries (not just "no error"), cover both sides
of every guard in the RFC, and check that errors are reported, not only that they are
caught. See the mutation section of the reference.

### 5.5 Existing tests

Update or remove existing tests that contradict the new behaviour, and say so.

## Step 6. Traceability

Make sure every scenario id has both a `[bb]` and an `[obs]` test and every invariant id
has a property or model-based test. Run `npm run verify -- <task-id> --stage test` (it
includes the traceability check, see *Verify*); if the repository has no such script, list
the mapping in the commit body.

## Step 7. Run the tests

Run the test command from `tests/README.md`. Confirm that:

- the tests compile / load;
- existing unaffected tests still pass;
- new tests fail only because the feature is not implemented yet (not because of
  mistakes in the tests or in telemetry capture).

## Verify against the layers above

The tests must cover the RFC and the catalog they refine:

- `npm run verify -- <task-id> --stage test` passes: everything from the event stage still
  holds, and every scenario id has a `[bb]` and an `[obs]` test and every invariant id a
  property or model-based test (traceability).
- Every log, span and metric in the RFC *Observability* table is asserted in an `[obs]` test.
- Payloads are validated against schemas loaded from `events/`, never copied into `tests/`.
- New tests fail only because the feature is missing (Step 7).

## Step 8. Commit

1. `git add tests/`
2. Commit with the message `test(<task-id>): <short summary>` and list in the body the
   mapping scenario id → black-box test, white-box test; invariant id → test.
   End the commit message with the trailer `Pipeline-Step: test`
   (`git commit --trailer "Pipeline-Step: test"`): `scripts/human-edits.mjs` uses it to tell
   the agent's commits from human edits.
3. Do not push unless the user asks.

## Finish

Tell the user the branch (`test/<task-id>`), the traceability table, which tests
currently fail and why, any gaps you asked about, and the next step:
`/feature-from-tests <task-id>`.

## Stack specifics (generated by /pipeline-init)

Stack: Node 24, TypeScript, Vitest 5, fast-check 4, ajv, OpenTelemetry in-memory capture,
Temporal dev server + Redpanda (Kafka) started by `tests/harness/global-setup.ts`.
Read `tests/README.md` and the self-tests in `tests/examples/` before writing tests.

- **Files**: `tests/<task-id>/` with `*.scenario.test.ts` (`[bb]`), `*.obs.test.ts` (`[obs]`),
  `*.property.test.ts` and `*.model.test.ts` (`[INV-...]`), plus a shared
  `tests/<task-id>/system.ts` that starts the system under test.
- **System under test**: import `startApp` from `source/<component>/src/app.ts` inside the
  test file (`beforeAll`), with `uniqueTaskQueue()`, `inject('temporalAddress')`,
  `inject('kafkaBrokers')`, a test-specific topic name and test fixtures (for example
  customer limits). Until step 4 the import fails: that is the expected failure. Write the
  `startApp` contract you need (config fields, returned `baseUrl`, `stop()`) in
  `system.ts` and in the commit body, so step 4 implements exactly that.
- **Black-box**: call the HTTP API with `fetch`, read published messages with
  `TopicRecorder` (`waitFor(key)`, `settled(key)` to prove nothing more arrives), validate
  every payload with `assertMatchesSchema(id, version, payload)`.
- **Observability**: same setup; `const before = await collectMetrics()`, run the scenario,
  then `oneSpan(name, attrs)`, `parentSpanId(child) === parent.spanContext().spanId`,
  same `traceId` across HTTP span, activity spans and the Kafka `traceparent` header,
  `await metricDelta(before, name, labels)`, `logEvents(event, fields)`.
- **Property-based**: `fc.assert(fc.property(...))` on domain functions (pure, fast) and
  `fc.asyncProperty` against the running system for end-to-end properties (keep
  `numRuns` small, e.g. 15). `FC_SEED` replays.
- **Model-based**: `fc.asyncModelRun` with `fc.commands([...])`, commands that call the HTTP
  API and compare with an in-test model after each step; keep `maxCommands` small.
- **Run**: `npm test -- tests/<task-id>`; `npm run traceability <task-id>`.
