---
name: feature-from-tests
description: Step 4 of the delivery pipeline. Creates branch feature/<task-id> from test/<task-id> and implements the code changes in source/, with mandatory logs, traces and metrics, until the RFC is satisfied, black-box and observability tests pass and mutation testing shows the tests catch bugs. Use when the user runs /feature-from-tests <task-id> or asks to implement a pipeline task.
argument-hint: <task-id>
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(git status:*), Bash(git branch:*), Bash(git checkout:*), Bash(git switch:*), Bash(git add:*), Bash(git commit:*), Bash(git log:*), Bash(git diff:*), Bash(git show:*), Bash(git merge:*), Bash(git rev-parse:*), Bash(npm:*), Bash(npx:*)
disable-model-invocation: true
---

# Implement a task

You are running step 4 of the pipeline **rfc → event → test → feature → check**.
Your job is to change the code in `source/` so that it does what the RFC describes,
matches the contracts in the event catalog, is fully observable, and makes the tests pass.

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
| `source/README.md`, `source/<component>/CONTEXT.md` of each component you change | reference | stack, layout, parent contract, local rules |
| `.pipeline/config.yml` | reference | `components`, `tests.mutation`, `observability` |
| `docs/observability-conventions.md` | reference | all |
| `.claude/rules/`, `docs/review-rules.md` | reference | rules for `source` and `general` |
| `rfcs/<task-id>.md` on `test/<task-id>` | working | *Proposal*, *Use cases* (ids and Then steps), *Observability*, *Implementation plan* |
| `git diff rfc/<task-id>...event/<task-id> -- events/` | working | schemas and channels of the messages you produce or consume, the ADR |
| `git diff event/<task-id>...test/<task-id> -- tests/` | working | the new tests and `tests/<task-id>/system.ts` |
| Code of the components you change | working | the files the plan names |

## Step 1. Gather the inputs

1. Run `git status`. If there are uncommitted changes, ask the user how to proceed.
2. Check that branch `test/<task-id>` exists. If not, tell the user to run
   `/tests-from-events <task-id>` first and stop.
3. Run `npm run pipeline:status -- <task-id>`. If an earlier step is out of date (it has
   not merged the branch before it, or its ADR or tests lack RFC ids), tell the user and
   suggest re-running that step first.
4. Load the files from *Inputs*, on `test/<task-id>`.

## Step 2. Create the branch

- If `feature/<task-id>` already exists, switch to it and merge `test/<task-id>` into it,
  asking before resolving any conflicts.
- Otherwise: `git switch -c feature/<task-id> test/<task-id>`.

## Step 3. Plan

Read `source/README.md` and the code of the affected services to learn the stack and
conventions. Write a short plan (files to change, in order) based on the RFC
*Implementation plan*, including the instrumentation for every scenario, and show it to
the user. Wait for confirmation if the plan differs from the RFC or touches services the
RFC does not mention.

## Step 4. Implement

- Follow the existing code style, structure and libraries. Do not add a new dependency
  without asking.
- Producers and consumers must match the catalog exactly: message names, versions,
  channel addresses, payload fields and types from `events/**/schema.json`.
- Handle the failure and edge cases listed in the RFC (validation, retries,
  idempotency, ordering).
- Add or update unit tests next to the code where the project has them.

### Observability is mandatory

Every feature or change in logic ships with logs, traces and metrics, following
`docs/observability-conventions.md`:

- **Traces:** a span for every handled command / query / event and every published
  message, with the names, kinds and attributes from the conventions; trace context
  propagated through message headers so a whole catalog flow is one trace; error status
  and recorded exception on failures.
- **Metrics:** the published / processed counters and duration histograms per message
  with `service`, `message`, `version`, `outcome` labels; flow step metrics with the
  catalog `flow` and `step` ids; domain counters for business decisions named in the RFC.
  If the RFC changes a catalog flow, the metrics and spans must change with it (new steps
  emitted, removed steps no longer emitted), so the change is visible on dashboards.
- **Logs:** structured, with `trace_id`, `span_id`, `service` and business keys, at the
  levels from the RFC; no personal data or secrets; no high-cardinality metric labels.

A logic change without matching telemetry is incomplete, even if the black-box tests pass.

### Do not edit the tests

**Do not edit the integration tests in `tests/` to make them pass.** If a test looks
wrong, stop and explain why to the user; a fix belongs on `test/<task-id>` and is then
merged forward. If you find that the RFC or the catalog is wrong or incomplete, stop and
tell the user rather than silently diverging from it.

## Step 5. Verify

1. Run the build, linters, unit tests and all tests in `tests/` (commands from
   `source/README.md`, `tests/README.md` or `.pipeline/config.yml`). Both the black-box
   (`[bb]`) and the observability (`[obs]`) test of every scenario must pass, as well as
   property-based and model-based tests.
2. Run **mutation testing** on the changed code with the tool from `.pipeline/config.yml`
   (incremental / scoped to changed files). Compare the score with the threshold there.
   For every surviving mutant in changed code, decide with the user:
   - add or strengthen a test on `test/<task-id>` and merge it forward (preferred);
   - or accept it with a reason (equivalent mutant, logging-only line) recorded in the
     commit body.
3. Run `npm run lint` and `npm run fitness` in `events/` to make sure the catalog still
   holds.

## Verify against the layers above

The code must agree with every layer above it:

- `npm run verify -- <task-id> --stage feature` passes: all earlier layers still hold, and
  every message the RFC adds or changes is referenced in `source/`.
- Tests and mutation testing pass (Step 5).
- By reading: every message the code publishes or consumes is in that service's `sends` /
  `receives` in the catalog, with the same version and channel; every catalog flow step the
  RFC changes is emitted as a span and a flow-step metric.
- `git diff test/<task-id>...HEAD -- rfcs/ events/ tests/` is empty: this step changed only
  `source/`.

## Step 6. Commit

1. `git add source/`
2. Commit with the message `feat(<task-id>): <short summary>`; in the body, the mutation
   score and any accepted surviving mutants. End the commit message with the trailer `Pipeline-Step: feature`
   (`git commit --trailer "Pipeline-Step: feature"`): `scripts/human-edits.mjs` uses it to tell
   the agent's commits from human edits.
3. Do not push or open a pull request unless the user asks.

## Finish

Tell the user the branch (`feature/<task-id>`), a summary of the code and instrumentation
changes per service, the test and mutation results, anything that deviates from the RFC,
and that the branch chain is ready for review: `rfc/<task-id>` → `event/<task-id>` →
`test/<task-id>` → `feature/<task-id>`. After the review, the next step is
`/rules-from-review <task-id>`.

## Stack specifics (generated by /pipeline-init)

Stack: Node 24, TypeScript 5.9 (tsx, no emit), Temporal TypeScript SDK 1.27, kafkajs 2.2,
`node:http`, OpenTelemetry API 1.9 / api-logs 0.223. Read `source/README.md`.

- **Layout**: `source/<component>/src/{domain/,workflows.ts,activities.ts,api.ts,telemetry.ts,app.ts,main.ts}`.
  Workflows import only `@temporalio/workflow` and activity types; business logic lives in
  `domain/` (pure) and activities. dependency-cruiser enforces both (`npm run arch`).
- **Worker in-process**: `Worker.create({ connection: await NativeConnection.connect(...),
  taskQueue, workflowsPath: join(__dirname, 'workflows.ts'), activities })`.
- **Instrumentation API**:
  `trace.getTracer(service).startActiveSpan(name, { kind, attributes }, ctx, fn)`;
  `metrics.getMeter(service).createCounter(name)` / `createHistogram(name, { unit: 's' })`;
  `logs.getLogger(service).emit({ severityNumber, severityText, body, attributes: { event, service, ... } })`;
  context across the workflow: `propagation.inject` in the API, carrier as a workflow
  argument, `propagation.extract(ROOT_CONTEXT, carrier)` in activities; Kafka header
  `traceparent`. On errors: `span.recordException(err)`, `span.setStatus({ code: SpanStatusCode.ERROR })`.
- **Verify**: `npm run typecheck && npm test && npm run check`; mutation: `npm run mutation`
  (StrykerJS, `stryker.config.mjs`, break threshold 80 %, HTML report in `reports/mutation/`).
