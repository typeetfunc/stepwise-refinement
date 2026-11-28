# Source code

Service code for the domains described in the event catalog (`events/`).
`/feature-from-tests <task-id>` reads this file before changing code.

## Stack (from `/pipeline-init`)

- Node 24, TypeScript 5.9 run with `tsx` (no emit); dependencies in the root `package.json`.
- Temporal TypeScript SDK 1.27: a component is an HTTP API (`node:http`) that starts
  workflows, a worker with workflows and activities, and Kafka producers (kafkajs).
- Telemetry through the OpenTelemetry **API only** (`@opentelemetry/api`,
  `@opentelemetry/api-logs`); the process entry point (`main.ts`) registers the SDK and
  exporters, tests register in-memory ones.

## Layout per component

```
source/<component>/src/
  domain/        pure business logic, no I/O (checked by dependency-cruiser), with *.test.ts
                 unit and property tests: the fast mutation tier
  workflows.ts   Temporal workflows: deterministic, imports only @temporalio/workflow and
                 activity types (checked by dependency-cruiser); not mutated by Stryker
  activities.ts  side effects: limits, publishing to Kafka, with spans / metrics / logs
  api.ts         HTTP handlers
  telemetry.ts   tracer, meter, logger for the component
  app.ts         startApp(config): API + worker + producer, used by main.ts and tests
  main.ts        process entry point: OTel SDK, config from env
```

## Commands

```bash
npm run typecheck
npm run test:unit                # unit / property tests next to the code, no infrastructure
npm run mutation:unit            # StrykerJS on domain/ with those tests (seconds)
npm run mutation:integration     # StrykerJS on api / activities / telemetry with tests/ (minutes)
npm run mutation                 # both
npm run check
```

Components are documented below as they are added.

## installments (InstallmentsService, EX-1)

Installment plan checkout: `POST /installment-plans` (`CreateInstallmentPlan@0.0.1`) starts
Temporal workflow `installmentPlanWorkflow` (id `installment-plan-<planId>`), which reserves the
customer's limit and publishes `InstallmentPlanCreated@0.0.1` or `InstallmentPlanRejected@0.0.1`
to Kafka topic `bnpl.installments.events`; `GET /installment-plans/{planId}` reads the plan
through the workflow query `status`. RFC: `rfcs/EX-1.md`, catalog: `events/domains/Installments/`.

| File | What |
|------|------|
| `domain/validation.ts` | rules of `CreateInstallmentPlan`, request equality for idempotency |
| `domain/schedule.ts` | `buildSchedule`: split with remainder first, due every 30 days |
| `domain/ledger.ts` | `LimitsLedger`: `reserved + amount <= limit`, idempotent by `planId` (in memory) |
| `activities.ts` | `reserveLimit`, `publishPlanCreated`, `publishPlanRejected` with spans, metrics, logs |
| `workflows.ts` | orchestration and the `status` query |
| `api.ts` | HTTP handlers, duplicate / conflict handling, SERVER spans |
| `app.ts` | `startApp(config)` used by `main.ts` and the tests |
| `otel.ts` | OTel SDK: OTLP/HTTP exporters for traces, metrics, logs (console with `OTEL_EXPORTER=console`) |
| `main.ts` | process entry point, configuration from the environment |

Run locally (Temporal dev server and a Kafka broker running):

```bash
temporal server start-dev
CUSTOMER_LIMITS='{"c-1":100000}' KAFKA_BROKERS=localhost:9092 npm start
```

Environment: `TEMPORAL_ADDRESS` (`localhost:7233`), `TEMPORAL_NAMESPACE` (`default`),
`TEMPORAL_TASK_QUEUE` (`installments`), `KAFKA_BROKERS` (`localhost:9092`), `KAFKA_TOPIC`
(`bnpl.installments.events`), `PORT` (`8080`), `CUSTOMER_LIMITS` (JSON object
customer id → limit in minor units; customers not listed have limit 0),
`OTEL_EXPORTER_OTLP_ENDPOINT` (`http://localhost:4318`), `OTEL_EXPORTER=console` to print
telemetry instead. The Kafka topic must exist: the service does not create topics.

Limits and reservations live in process memory in this version (RFC EX-1, open questions).
