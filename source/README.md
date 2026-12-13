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
  domain/        pure business logic, no I/O (checked by dependency-cruiser)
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
npm test -- source/<component>   # unit tests next to the code
npm run mutation                 # StrykerJS
npm run check
```

Every component has a `source/<component>/CONTEXT.md` (written by `/pipeline-init` from
`.claude/skills/pipeline-init/references/component-context.md`): its stack, its contract
with the parent system (guarantees and assumptions) and its local rules. The pipeline
skills read it before changing the component, and a sub-task `<task-id>-<component>`
starts from it.

Components are documented below as they are added.
