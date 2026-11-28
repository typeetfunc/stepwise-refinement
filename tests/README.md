# Integration tests

Integration tests that check the services in `source/` against the contracts in the
event catalog (`events/`). Stack chosen by `/pipeline-init` (see `.pipeline/config.yml`).

## Stack

- Node 24 (`.nvmrc`), TypeScript run directly by Vitest 5 (no build step).
- **Temporal**: a dev server started from the `temporal` CLI on `PATH` (or `TEMPORAL_CLI`;
  without both, the SDK downloads one). Install: `brew install temporal`.
- **Kafka**: Redpanda in Docker via Testcontainers. Docker must be running.
- fast-check (property-based and model-based), ajv (schemas from `events/`),
  OpenTelemetry SDK with in-memory exporters (telemetry capture), StrykerJS (mutation).

## Layout

```
tests/
  harness/
    global-setup.ts     starts Temporal and Redpanda once per run, provides addresses (inject())
    setup-telemetry.ts  per test process: in-memory OTel providers, quiet Temporal logs, reset per test
    telemetry.ts        oneSpan, parentSpanId, collectMetrics + metricDelta, logEvents
    schemas.ts          assertMatchesSchema(<message id>, <version>, payload) from the catalog
    kafka.ts            TopicRecorder: records a topic, waitFor(key), settled(key)
    temporal.ts         client / worker connections, uniqueTaskQueue()
  examples/             harness self-tests (one of each kind), not tied to an RFC
  <task-id>/            tests for one task (written by /tests-from-events)
```

Each test file starts its own Temporal worker (unique task queue) and the system under
test in-process, so Stryker can switch mutants in the code the tests exercise.

## Naming and traceability

Test names carry the RFC ids: `[UC-<task>-NN.M][bb]`, `[UC-<task>-NN.M][obs]`,
`[INV-<task>-NN]`. `npm run traceability` fails if a scenario lacks a `[bb]` or `[obs]` test
or an invariant lacks a property / model-based test.

## Commands

```bash
npm test                 # everything
npm run test:bb          # black-box scenario tests
npm run test:obs         # observability tests
npm run test:property    # property-based (files *.property.test.ts)
npm run test:model       # model-based (files *.model.test.ts)
npm run traceability     # every UC has [bb] + [obs], every INV has a test
npm run mutation         # StrykerJS on source/, break threshold 80 %
npm run check            # typecheck, lint, format, architecture, traceability, catalog
```

Replay a failing property: `FC_SEED=<seed> npm run test:property` (the seed is printed on failure).
