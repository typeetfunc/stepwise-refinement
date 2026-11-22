---
id: <task-id>
title: <short title>
status: draft # draft | accepted | rejected | superseded
authors:
  - <name>
created: <YYYY-MM-DD>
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
(for example `InstallmentPlanCreated@0.0.1`).

## Proposal

How the system behaves after the change: happy path, failure cases, retries,
idempotency, ordering.

## Event catalog changes

One entry per resource. Read by `/events-from-rfc`.

| Action | Type | Id | Version | Domain / Service | Owner | Producers | Consumers |
|--------|------|----|---------|------------------|-------|-----------|-----------|
| add    | event | ExampleHappened | 0.0.1 | Installments / InstallmentsService | bnpl-platform | InstallmentsService | CustomersService |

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

## Integration test plan

Scenarios in Given / When / Then form. Read by `/tests-from-events`.

1. **<scenario name>**
   - Given:
   - When:
   - Then:

## Implementation plan

Code changes per service, in order. Read by `/feature-from-tests`.

1. `<Service>`:

## Rollout

Migration, feature flags, monitoring, rollback.

## Alternatives considered

## Open questions

- [ ]
