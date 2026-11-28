---
id: EX-1
title: Installment plan checkout
status: accepted # draft | accepted | rejected | superseded
authors:
  - Andrey
  - Claude
created: 2026-11-28
---

# EX-1: Installment plan checkout

## Summary

A merchant's checkout asks InstallmentsService to split an order into an installment plan
(`POST /installment-plans`). A Temporal workflow reserves the customer's credit limit and
either builds a payment schedule (3, 4 or 6 installments, every 30 days) and publishes
`InstallmentPlanCreated`, or publishes `InstallmentPlanRejected` when the limit is too
small. The checkout polls `GET /installment-plans/{planId}` for the outcome. This is the
first flow of the BNPL platform and the example task of the pipeline.

## Problem and goals

- Problem: there is no way to turn an order into an installment plan; the catalog is empty.
- Goals:
  - one durable, idempotent checkout flow on Temporal: request, limit reservation, outcome event;
  - a payment schedule that always adds up to the order amount;
  - the customer's reserved amount never exceeds their limit, under retries and duplicates;
  - the flow visible in traces, metrics and logs end to end.
- Non-goals: payments collection, cancellation and refunds, multiple currencies, limit
  management API (limits are configuration in this version), authentication.

## Current state

Nothing exists: no domains, services, messages or flows in the catalog, no code in
`source/`. The pipeline stack is set up by `/pipeline-init` (Node 24, Temporal, Kafka).

## Proposal

**InstallmentsService** (new, team `bnpl-platform`) has three parts in one deployable:

1. **HTTP API.**
   - `POST /installment-plans` takes the command `CreateInstallmentPlan`. It validates the
     body; invalid → `400 {"error":"VALIDATION_FAILED","details":[...]}`, nothing started.
     Valid → starts workflow `installmentPlanWorkflow` with workflow id
     `installment-plan-<planId>` and answers `202 {"planId","status":"PENDING"}`.
   - The same `planId` again with an identical body → `202` with the current status, no
     second workflow (idempotent). The same `planId` with a different body →
     `409 {"error":"PLAN_ID_CONFLICT"}`.
   - `GET /installment-plans/{planId}` (query `GetInstallmentPlan`) → `200` with the plan
     (`status` `PENDING` | `ACTIVE` | `REJECTED`, plus `installments` when `ACTIVE` and
     `reason` when `REJECTED`), read through a workflow query; unknown id → `404
     {"error":"PLAN_NOT_FOUND"}`.
2. **Workflow** `installmentPlanWorkflow(request, traceCarrier)`: deterministic
   orchestration only. Calls activity `reserveLimit`; if reserved, calls
   `publishPlanCreated`, else `publishPlanRejected`. Status is exposed through the
   workflow query `status`. Activities are retried by Temporal (default policy).
3. **Activities** (all side effects):
   - `reserveLimit(planId, customerId, amountMinor)`: reserves the amount against the
     customer's limit if `reserved + amount <= limit`. Idempotent by `planId`: a retried
     reservation for the same plan returns the first result and never reserves twice.
     A customer without a configured limit has limit `0`.
   - `publishPlanCreated(...)`: builds the schedule with the domain function (below) and
     publishes `InstallmentPlanCreated@0.0.1` to Kafka topic `bnpl.installments.events`,
     key `planId`, header `traceparent`. A failed publish fails the activity and Temporal
     retries it (default retry policy, no maximum attempts) until the broker accepts it.
   - `publishPlanRejected(...)`: publishes `InstallmentPlanRejected@0.0.1`, reason
     `LIMIT_EXCEEDED`.

**Schedule rule** (pure domain function): `n` installments; `base = floor(amount / n)`,
the first `amount mod n` installments get `base + 1`; installment `i` (1-based) is due
`createdAt (UTC date) + 30 * i days`. The clock is injected (tests fix it).

**Validation** of `CreateInstallmentPlan`: `planId` UUID; `customerId`, `orderId` non-empty
strings up to 64 chars; `amountMinor` integer `1000..10000000` (10.00–100 000.00 EUR);
`currency` `"EUR"`; `installmentsCount` one of `3, 4, 6`; no other fields.

Ordering and delivery: exactly one outcome event per `planId` (Temporal workflow id
uniqueness plus idempotent activities); Kafka at-least-once, so consumers deduplicate by
`planId`. Events of one plan share the key, so they keep their order in a partition.

## Use cases (BDD)

Every use case and scenario has a stable id. Tests reference these ids, so never renumber;
add new ids instead. Format: use case `UC-<task-id>-NN`, scenario `UC-<task-id>-NN.M`.
Read by `/tests-from-events` (one black-box and one white-box test per scenario).

Fixed values in all scenarios: today is `2026-12-01T10:00:00Z`, currency `EUR`.

### UC-EX-1-01: Create an installment plan

**As a** merchant checkout **I want** to split an order into installments **so that** the
customer can pay over time within their credit limit.

```gherkin
@UC-EX-1-01.1
Scenario: Plan within the limit is created with an even schedule
  Given customer "c-1" has a limit of 100000 and nothing reserved
  When the checkout sends CreateInstallmentPlan planId "P1", customer "c-1", order "o-1", amountMinor 30000, installmentsCount 3
  Then the response is 202 with status "PENDING"
  And InstallmentPlanCreated is published on "bnpl.installments.events" with key "P1" and installments
    | number | dueDate    | amountMinor |
    | 1      | 2026-12-31 | 10000       |
    | 2      | 2027-01-30 | 10000       |
    | 3      | 2027-03-01 | 10000       |
  And GET /installment-plans/P1 returns status "ACTIVE" with the same installments

@UC-EX-1-01.2
Scenario: Remainder goes to the first installments
  Given customer "c-2" has a limit of 100000
  When the checkout creates plan "P2" for amountMinor 10000 with installmentsCount 3
  Then InstallmentPlanCreated for "P2" has installment amounts 3334, 3333, 3333

@UC-EX-1-01.3
Scenario: Amount above the limit is rejected
  Given customer "c-3" has a limit of 20000
  When the checkout creates plan "P3" for amountMinor 30000 with installmentsCount 3
  Then the response is 202 with status "PENDING"
  And InstallmentPlanRejected is published with key "P3" and reason "LIMIT_EXCEEDED"
  And no InstallmentPlanCreated is published for "P3"
  And GET /installment-plans/P3 returns status "REJECTED" with reason "LIMIT_EXCEEDED"

@UC-EX-1-01.4
Scenario: Limit used by an earlier plan is not available to the next one
  Given customer "c-4" has a limit of 50000
  And plan "P4a" for amountMinor 30000 was created for "c-4"
  When the checkout creates plan "P4b" for amountMinor 30000 for "c-4"
  Then InstallmentPlanRejected is published for "P4b" with reason "LIMIT_EXCEEDED"

@UC-EX-1-01.5
Scenario: Amount exactly equal to the available limit is accepted
  Given customer "c-5" has a limit of 50000
  And plan "P5a" for amountMinor 20000 was created for "c-5"
  When the checkout creates plan "P5b" for amountMinor 30000 with installmentsCount 6
  Then InstallmentPlanCreated is published for "P5b" with six installments of 5000

@UC-EX-1-01.6
Scenario Outline: Invalid request is refused without starting a plan
  When the checkout sends CreateInstallmentPlan with <field> = <value>
  Then the response is 400 with error "VALIDATION_FAILED" naming <field>
  And no workflow is started and no event is published for that planId
  Examples:
    | field             | value          |
    | installmentsCount | 5              |
    | amountMinor       | 999            |
    | amountMinor       | 10000001       |
    | currency          | "USD"          |
    | planId            | "not-a-uuid"   |
    | customerId        | ""             |

@UC-EX-1-01.7
Scenario: Duplicate request is idempotent
  Given plan "P7" for customer "c-7" (limit 100000) and amountMinor 30000 was created
  When the checkout sends the identical CreateInstallmentPlan for "P7" again
  Then the response is 202 with the current status of "P7"
  And exactly one InstallmentPlanCreated is published for "P7"
  And only 30000 of the limit of "c-7" is reserved (a new plan for 70000 is still created)

@UC-EX-1-01.8
Scenario: Same planId with a different body is a conflict
  Given plan "P8" for amountMinor 30000 was created
  When the checkout sends CreateInstallmentPlan "P8" with amountMinor 40000
  Then the response is 409 with error "PLAN_ID_CONFLICT"
  And no second event is published for "P8"
```

### UC-EX-1-02: Get the plan status

**As a** merchant checkout **I want** to read the plan by id **so that** I can show the
outcome to the customer.

```gherkin
@UC-EX-1-02.1
Scenario: Unknown plan
  When the checkout requests GET /installment-plans/<random uuid>
  Then the response is 404 with error "PLAN_NOT_FOUND"
```

(Reading an existing plan is part of UC-EX-1-01.1 and UC-EX-1-01.3.)

### UC-EX-1-03: Survive an event broker outage

**As a** merchant checkout **I want** an accepted plan to be published even if Kafka is
briefly unavailable **so that** no accepted plan is lost and none is published twice.

```gherkin
@UC-EX-1-03.1
Scenario: Kafka is unavailable when the plan is published, then comes back
  Given customer "c-9" has a limit of 100000
  And the topic "bnpl.installments.events" cannot be written to
  When the checkout creates plan "P9" for amountMinor 30000
  Then the response is 202 with status "PENDING"
  And GET /installment-plans/P9 stays "PENDING" while the topic cannot be written to
  When the topic can be written to again
  Then exactly one InstallmentPlanCreated is published for "P9"
  And GET /installment-plans/P9 returns status "ACTIVE"
  And the limit of "c-9" is reserved once (30000)
```

## Invariants and models

Read by `/tests-from-events` for property-based and model-based tests.

**Invariants**:

| Id | Invariant | Scope |
|----|-----------|-------|
| INV-EX-1-01 | The installment amounts add up to `amountMinor` exactly | schedule (domain) |
| INV-EX-1-02 | There are exactly `installmentsCount` installments, every one ≥ 1; amounts differ by at most 1 and never increase from one installment to the next | schedule (domain) |
| INV-EX-1-03 | Installment `i` is due `createdAt` date + 30·i days: due dates strictly increase by 30 days | schedule (domain) |
| INV-EX-1-04 | For any sequence of requests, the sum reserved for a customer never exceeds the customer's limit; a plan is created if and only if its amount fits into what is still available | limits, end to end |
| INV-EX-1-05 | For any sequence of requests, including duplicates, every accepted `planId` gets exactly one outcome event (Created xor Rejected), and the event payload matches the catalog schema | end to end |

**State model** of a plan:

```mermaid
stateDiagram-v2
  [*] --> Pending: CreateInstallmentPlan (valid, new planId)
  Pending --> Active: limit reserved / InstallmentPlanCreated
  Pending --> Rejected: limit insufficient / InstallmentPlanRejected
  Active --> [*]
  Rejected --> [*]
```

| Transition | Trigger | Guard | Effect |
|------------|---------|-------|--------|
| ∅ → Pending | `CreateInstallmentPlan` | body valid, `planId` unknown | workflow started, `202` |
| Pending → Active | activity `reserveLimit` | `reserved + amount <= limit` | `reserved += amount`; `InstallmentPlanCreated` |
| Pending → Rejected | activity `reserveLimit` | `reserved + amount > limit` | `InstallmentPlanRejected(LIMIT_EXCEEDED)` |
| any → same | `CreateInstallmentPlan` duplicate | same `planId`, identical body | `202`, no effect |
| any → same | `CreateInstallmentPlan` conflict | same `planId`, different body | `409`, no effect |
| — | `CreateInstallmentPlan` invalid | body invalid | `400`, no effect |

Model for model-based tests: `limit` and `reserved` per customer, map `planId → (body, status)`.

## Event catalog changes

| Action | Type | Id | Version | Domain / Service | Owner | Producers | Consumers |
|--------|------|----|---------|------------------|-------|-----------|-----------|
| add | domain | Installments | 0.0.1 | — | bnpl-platform | — | — |
| add | service | InstallmentsService | 0.0.1 | Installments | bnpl-platform | — | — |
| add | command | CreateInstallmentPlan | 0.0.1 | Installments / InstallmentsService | bnpl-platform | MerchantCheckout (external) | InstallmentsService |
| add | query | GetInstallmentPlan | 0.0.1 | Installments / InstallmentsService | bnpl-platform | MerchantCheckout (external) | InstallmentsService |
| add | event | InstallmentPlanCreated | 0.0.1 | Installments / InstallmentsService | bnpl-platform | InstallmentsService | none yet (future payments) |
| add | event | InstallmentPlanRejected | 0.0.1 | Installments / InstallmentsService | bnpl-platform | InstallmentsService | none yet |
| add | channel | bnpl.installments.events | 0.0.1 | — | bnpl-platform | InstallmentsService | — |
| add | team | bnpl-platform | — | — | — | — | — |
| add | flow | InstallmentPlanCheckout | 0.0.1 | Installments | bnpl-platform | — | — |
| add | adr | EX-1 | 1.0.0 | Installments | bnpl-platform | — | — |

Commands and queries travel over HTTP (`POST /installment-plans`,
`GET /installment-plans/{planId}`); events over Kafka topic `bnpl.installments.events`
(key `planId`, header `traceparent`).

Flow `InstallmentPlanCheckout` (step ids are metric labels, keep them stable):

1. `create-installment-plan` — MerchantCheckout sends `CreateInstallmentPlan` to InstallmentsService.
2. `reserve-limit` — InstallmentsService reserves the customer's limit.
3. `plan-created` — limit reserved: `InstallmentPlanCreated` published.
4. `plan-rejected` — limit insufficient: `InstallmentPlanRejected` published.

Schemas:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "CreateInstallmentPlan",
  "type": "object",
  "additionalProperties": false,
  "required": ["planId", "customerId", "orderId", "amountMinor", "currency", "installmentsCount"],
  "properties": {
    "planId": { "type": "string", "format": "uuid" },
    "customerId": { "type": "string", "minLength": 1, "maxLength": 64 },
    "orderId": { "type": "string", "minLength": 1, "maxLength": 64 },
    "amountMinor": { "type": "integer", "minimum": 1000, "maximum": 10000000 },
    "currency": { "const": "EUR" },
    "installmentsCount": { "enum": [3, 4, 6] }
  }
}
```

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "GetInstallmentPlan (response)",
  "type": "object",
  "additionalProperties": false,
  "required": ["planId", "customerId", "orderId", "amountMinor", "currency", "installmentsCount", "status"],
  "properties": {
    "planId": { "type": "string", "format": "uuid" },
    "customerId": { "type": "string" },
    "orderId": { "type": "string" },
    "amountMinor": { "type": "integer" },
    "currency": { "const": "EUR" },
    "installmentsCount": { "enum": [3, 4, 6] },
    "status": { "enum": ["PENDING", "ACTIVE", "REJECTED"] },
    "installments": { "$ref": "#/$defs/installments" },
    "reason": { "enum": ["LIMIT_EXCEEDED"] }
  },
  "$defs": {
    "installments": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["number", "dueDate", "amountMinor"],
        "properties": {
          "number": { "type": "integer", "minimum": 1 },
          "dueDate": { "type": "string", "format": "date" },
          "amountMinor": { "type": "integer", "minimum": 1 }
        }
      }
    }
  }
}
```

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "InstallmentPlanCreated",
  "type": "object",
  "additionalProperties": false,
  "required": ["planId", "customerId", "orderId", "amountMinor", "currency", "installments", "createdAt"],
  "properties": {
    "planId": { "type": "string", "format": "uuid" },
    "customerId": { "type": "string", "minLength": 1, "maxLength": 64 },
    "orderId": { "type": "string", "minLength": 1, "maxLength": 64 },
    "amountMinor": { "type": "integer", "minimum": 1000, "maximum": 10000000 },
    "currency": { "const": "EUR" },
    "installments": {
      "type": "array",
      "minItems": 3,
      "maxItems": 6,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["number", "dueDate", "amountMinor"],
        "properties": {
          "number": { "type": "integer", "minimum": 1, "maximum": 6 },
          "dueDate": { "type": "string", "format": "date" },
          "amountMinor": { "type": "integer", "minimum": 1 }
        }
      }
    },
    "createdAt": { "type": "string", "format": "date-time" }
  }
}
```

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "InstallmentPlanRejected",
  "type": "object",
  "additionalProperties": false,
  "required": ["planId", "customerId", "orderId", "amountMinor", "currency", "reason", "rejectedAt"],
  "properties": {
    "planId": { "type": "string", "format": "uuid" },
    "customerId": { "type": "string", "minLength": 1, "maxLength": 64 },
    "orderId": { "type": "string", "minLength": 1, "maxLength": 64 },
    "amountMinor": { "type": "integer", "minimum": 1000, "maximum": 10000000 },
    "currency": { "const": "EUR" },
    "reason": { "enum": ["LIMIT_EXCEEDED"] },
    "rejectedAt": { "type": "string", "format": "date-time" }
  }
}
```

Compatibility: all resources are new; nothing to keep compatible.

## Observability

Service label `service="InstallmentsService"`, catalog versions `0.0.1`, flow
`flow="InstallmentPlanCheckout"`. Span `S` = `InstallmentsService process CreateInstallmentPlan`
(SERVER, attributes `plan.id`, `http.response.status_code`). Activity spans are children of
`S` (context goes through the workflow argument), so one request is one trace. Every log
line has `service`, `plan.id` and the trace context; no amounts with personal data, no
names (customer ids are opaque).

| Scenario | Logs (event, level, required fields) | Spans (name, kind, key attributes, parent) | Metrics (name, type, labels, expected change) |
|----------|--------------------------------------|--------------------------------------------|-----------------------------------------------|
| UC-EX-1-01.1 | `installment_plan.requested` INFO `plan.id, customer.id`; `limit.reserved` INFO `plan.id, customer.id`; `installment_plan.created` INFO `plan.id, installments.count=3`; no WARN/ERROR | `S` status 202; `InstallmentsService reserveLimit` INTERNAL, child of `S`, `limit.outcome=reserved`; `InstallmentsService publish InstallmentPlanCreated` PRODUCER, child of `S`, `messaging.system=kafka`, `messaging.destination.name=bnpl.installments.events`, `messaging.message.name=InstallmentPlanCreated`, `messaging.message.version=0.0.1`; Kafka header `traceparent` has the trace id of `S` | `messaging_messages_processed_total{message=CreateInstallmentPlan,version=0.0.1,outcome=success}` +1; `messaging_process_duration_seconds{message=CreateInstallmentPlan}` +1 sample; `installments_limit_reservations_total{outcome=reserved}` +1; `messaging_messages_published_total{message=InstallmentPlanCreated,version=0.0.1}` +1; `flow_step_total{step=create-installment-plan,outcome=success}`, `{step=reserve-limit,outcome=success}`, `{step=plan-created,outcome=success}` +1 each |
| UC-EX-1-01.2 | as 01.1 | as 01.1 | as 01.1 |
| UC-EX-1-01.3 | `installment_plan.requested` INFO; `limit.rejected` INFO `plan.id, reason=LIMIT_EXCEEDED`; `installment_plan.rejected` INFO `plan.id, reason`; no ERROR | `S`; `InstallmentsService reserveLimit` `limit.outcome=rejected` (status UNSET: a business outcome, not an error); `InstallmentsService publish InstallmentPlanRejected` PRODUCER, child of `S`; no `publish InstallmentPlanCreated` span | `installments_limit_reservations_total{outcome=rejected}` +1; `messaging_messages_published_total{message=InstallmentPlanRejected}` +1, `{message=InstallmentPlanCreated}` +0; `flow_step_total{step=reserve-limit,outcome=rejected}` +1, `{step=plan-rejected,outcome=success}` +1, `{step=plan-created}` +0 |
| UC-EX-1-01.4 | as 01.3 for `P4b` | as 01.3 for `P4b` | as 01.3 for `P4b` |
| UC-EX-1-01.5 | as 01.1 for `P5b`, `installments.count=6` | as 01.1 | as 01.1 |
| UC-EX-1-01.6 | `installment_plan.validation_failed` WARN `fields` (names only, no values) | `S` status 400, attribute `error.type=VALIDATION_FAILED`, span status UNSET; no activity spans | `messaging_messages_processed_total{message=CreateInstallmentPlan,outcome=rejected}` +1; `flow_step_total{step=create-installment-plan,outcome=rejected}` +1; no reservation or publish metrics |
| UC-EX-1-01.7 | second request: `installment_plan.duplicate` INFO `plan.id` | second `S` status 202, `plan.duplicate=true`; no new activity spans | `messaging_messages_processed_total{outcome=success}` +2 for the two requests; `messaging_messages_published_total{message=InstallmentPlanCreated}` +1 in total; `installments_limit_reservations_total{outcome=reserved}` +1 |
| UC-EX-1-01.8 | `installment_plan.conflict` WARN `plan.id` | `S` status 409, `error.type=PLAN_ID_CONFLICT` | `messaging_messages_processed_total{message=CreateInstallmentPlan,outcome=rejected}` +1; no new publish |
| UC-EX-1-03.1 | each failed attempt: `activity.failed` ERROR `plan.id, activity, error.type`; then the logs of UC-EX-1-01.1 once | each failed attempt: `InstallmentsService publish InstallmentPlanCreated` PRODUCER with status ERROR and a recorded exception, child of `S`; one successful publish span at the end; one `reserveLimit` span | `messaging_publish_failures_total{message=InstallmentPlanCreated,version=0.0.1}` ≥ +1; `messaging_messages_published_total{message=InstallmentPlanCreated}` +1 in total; `installments_limit_reservations_total{outcome=reserved}` +1; `flow_step_total{step=plan-created,outcome=success}` +1 |
| UC-EX-1-02.1 | `installment_plan.not_found` INFO `plan.id` | `InstallmentsService process GetInstallmentPlan` SERVER, status 404, `error.type=PLAN_NOT_FOUND` | `messaging_messages_processed_total{message=GetInstallmentPlan,version=0.0.1,outcome=rejected}` +1 |

`messaging_publish_failures_total{service, message, version}` counts failed publish attempts
(the attempt is retried by Temporal); it is the alert signal for broker problems.

Metric labels are only `service`, `message`, `version`, `outcome`, `flow`, `step`: never
`plan.id`, `customer.id` or amounts. Unexpected failures (Kafka down, Temporal unavailable)
set span status ERROR with the exception recorded, log ERROR and count `outcome=error`.

## Integration test plan

- Infrastructure: Temporal dev server and Redpanda from the test harness; the service
  starts in-process with a fixed clock and fixture limits.
- Broker outage (UC-EX-1-03.1): the test uses its own Redpanda container, so making the
  topic unwritable (it does not exist; the service never creates topics) affects no other
  test. The topic is created after the first failed attempts; Temporal's activity retry
  publishes the plan.
- Temporal activity retry: the duplicate-delivery cases are covered at the API level
  (UC-EX-1-01.7) and by the model-based test (INV-EX-1-04, INV-EX-1-05); retry of
  `reserveLimit` itself is covered by its idempotency by `planId`.

## Implementation plan

1. `InstallmentsService` (`source/installments`):
   1. `domain/`: `validateCreateInstallmentPlan`, `buildSchedule(amount, count, createdAt)`,
      `LimitsLedger` (limit, reserved, reservations by planId).
   2. `telemetry.ts`: tracer, meter (counters, histogram), logger helpers.
   3. `activities.ts`: `reserveLimit`, `publishPlanCreated`, `publishPlanRejected` with spans,
      metrics, logs; Kafka producer with `traceparent` header, `allowAutoTopicCreation: false`
      (topics are created by deployment), failed publishes counted in
      `messaging_publish_failures_total` and rethrown for Temporal's retry.
   4. `workflows.ts`: `installmentPlanWorkflow` and the `status` query.
   5. `api.ts`: `POST /installment-plans`, `GET /installment-plans/{planId}` with idempotency
      and conflict handling, spans, metrics, logs.
   6. `app.ts` `startApp(config)` and `main.ts` (SDK with OTLP/HTTP exporters for traces,
      metrics and logs to `OTEL_EXPORTER_OTLP_ENDPOINT`; console exporters when
      `OTEL_EXPORTER=console`; env config).

## Rollout

New service, no migration. Deploy with the Kafka topic `bnpl.installments.events`
created in advance (the service does not create topics). Telemetry goes over OTLP/HTTP to
the OpenTelemetry Collector at `OTEL_EXPORTER_OTLP_ENDPOINT`. Dashboards: `flow_step_total{flow="InstallmentPlanCheckout"}` by step
and outcome, rejection rate `installments_limit_reservations_total{outcome="rejected"}`.
Alert on `outcome="error"` and on `messaging_publish_failures_total` growing. Rollback: stop the service; running workflows resume when it
is back.

## Alternatives considered

- Reserve the limit inside the HTTP request and skip Temporal: simpler, but loses
  durability when publishing fails after the reservation.
- Separate LimitsService with its own events: the right shape later; for one flow it adds
  a second deployable and a saga without new behaviour.

## Open questions

- [ ] Limits are configuration in this version; a limits API is a later task.
- [ ] Limit release (cancellation) is out of scope; reserved amounts are never released.
