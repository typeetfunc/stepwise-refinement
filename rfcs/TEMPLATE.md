---
id: <task-id>
title: <short title>
status: draft # draft | accepted | rejected | superseded
authors:
  - <name>
created: <YYYY-MM-DD>
# parent: <parent-task-id>   # sub-tasks only: this RFC refines one component of the parent
---

# <task-id>: <title>

## Summary

One paragraph: what changes and why.

## Problem and goals

- Problem:
- Goals:
- Non-goals:

## Current state

What exists today. Reference catalog resources by id and version
(for example `InstallmentPlanCreated@0.0.1`) and flows by id.

## Proposal

How the system behaves after the change: happy path, failure cases, retries,
idempotency, ordering.

## Use cases (BDD)

Every use case and scenario has a stable id. Tests reference these ids, so never renumber;
add new ids instead. Format: use case `UC-<task-id>-NN`, scenario `UC-<task-id>-NN.M`.
Read by `/tests-from-events` (one black-box and one white-box test per scenario).

### UC-<task-id>-01: <use case name>

**As a** <actor> **I want** <capability> **so that** <benefit>.

```gherkin
@UC-<task-id>-01.1
Scenario: <happy path>
  Given <initial state>
  When <action / incoming command or event>
  Then <observable outcome>
  And <published event with key fields>

@UC-<task-id>-01.2
Scenario: <failure or edge case>
  Given ...
  When ...
  Then ...
```

## Invariants and models

Read by `/tests-from-events` for property-based and model-based tests.

**Invariants** (properties that must hold for any input / any sequence of operations):

| Id | Invariant | Scope |
|----|-----------|-------|
| INV-<task-id>-01 | <e.g. reserved amount never exceeds the customer limit> | LimitsService |

**State model** (for stateful / model-based tests), if the change has a lifecycle:

```mermaid
stateDiagram-v2
  [*] --> Requested
  Requested --> Reserved: LimitReserved
  Requested --> Rejected: LimitRejected
  Reserved --> Active: InstallmentPlanCreated
```

Commands / events that drive transitions, and their preconditions (guards):

| Transition | Trigger | Guard | Effect |
|------------|---------|-------|--------|

## Event catalog changes

One entry per resource. Read by `/events-from-rfc`.

| Action | Type | Id | Version | Domain / Service | Owner | Producers | Consumers |
|--------|------|----|---------|------------------|-------|-----------|-----------|
| add    | event | ExampleHappened | 0.0.1 | Installments / InstallmentsService | bnpl-platform | InstallmentsService | CustomersService |

Flows that change (EventCatalog `flows`), step by step.

Schemas for new or changed messages:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "ExampleHappened",
  "type": "object",
  "required": [],
  "properties": {}
}
```

Compatibility: backwards compatible / breaking (explain).

## Observability

Every scenario must be visible in telemetry. Read by `/tests-from-events` (white-box tests)
and `/feature-from-tests` (instrumentation). Follow `docs/observability-conventions.md`.

| Scenario | Logs (event, level, required fields) | Spans (name, kind, key attributes, parent) | Metrics (name, type, labels, expected change) |
|----------|--------------------------------------|--------------------------------------------|-----------------------------------------------|
| UC-<task-id>-01.1 | `installment_plan.created` INFO `planId, customerId, amount` | `InstallmentsService publish InstallmentPlanCreated` (producer), child of `CreateInstallmentPlan process` | `messaging_messages_published_total{message="InstallmentPlanCreated",version="0.0.1"}` +1 |

If a catalog flow changes, list which metrics or spans change with it, so the change is
visible on dashboards.

## Integration test plan

Anything the BDD scenarios above do not cover (infrastructure, performance, migration).

## Implementation plan

Code changes per service, in order. Read by `/feature-from-tests`.

1. `<Service>`:

## Parent contract

Sub-tasks only (frontmatter `parent:`); delete for a top-level task. Copy the relevant
lines from `source/<component>/CONTEXT.md` and the parent RFC. `npm run verify` checks that
every parent id named here exists in the parent RFC.

- **Assumes:** what this component relies on from the parent and the other components
  (messages it receives, services it calls, delivery and ordering semantics).
- **Guarantees:** the parent ids this sub-task satisfies, for example
  `UC-<parent-task-id>-01.2`, `INV-<parent-task-id>-01`.

## Rollout

Migration, feature flags, monitoring and alerts, rollback.

## Alternatives considered

## Open questions

- [ ]
