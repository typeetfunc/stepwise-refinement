---
paths:
  - source/**
---

# Rules for service code (from code review)

Registry: `docs/review-rules.md`. Automated parts run in `npm run check`.

## R-source-001: Retried work must produce the same result

Anything a Temporal activity publishes or stores must be the same on every attempt: take
time, generated ids and random values from the workflow arguments (fixed once, when the
request is accepted), never from a clock or a generator inside the activity.
Why: activities are retried (UC-EX-1-03.1); a retry after a successful `send` published a
second event with a different `createdAt` and due dates.
Automated: ESLint `no-restricted-syntax` forbids `new Date()`, `Date.now()`, `.clock()`,
`.now()`, `.randomUUID()`, `.random()` in `source/**/activities.ts`.

```ts
// bad (activity)
const createdAt = deps.clock();
// good: the API fixes the time once, the workflow passes it on
args: [request, carrier, deps.clock().toISOString()]           // api.ts
async publishPlanCreated(request, carrier, requestedAt: string) // activities.ts
```

## R-source-002: Parse untrusted input inside the instrumented handler

Every step that reads client input (body, path segments, query) runs inside `handle()` and
turns a parse failure into a 4xx, so it gets a span, a metric and a log.
Why: `decodeURIComponent` threw outside `handle()`: 500, no span, no metric.
Automated: ESLint `no-restricted-globals` forbids `decodeURIComponent` in `source/`; use
`decodePathSegment()` (returns `undefined` on bad input).

## R-source-003: Ids are canonical at the boundary

Normalise identifiers right after validation (UUIDs to lower case) and use only the
normalised value for workflow ids, ledger keys and message keys.
Why: `ABCD…` and `abcd…` started two plans and reserved the limit twice (INV-EX-1-04/05).

## R-source-004: Bound every input you buffer

Read request bodies with a size cap (`MAX_BODY_BYTES`, 16 KiB for commands) and answer
`413 PAYLOAD_TOO_LARGE`; never collect an unbounded stream in memory.
Why: one multi-GB POST would kill the process together with its Temporal worker.

## R-source-005: Start and stop resources as a unit

When startup fails half-way, stop what already started (reverse order) and rethrow;
listen with an `'error'` handler. On shutdown, flush telemetry whatever happens and exit
non-zero when stopping failed.
Why: EADDRINUSE leaked the producer and the worker; a failed stop exited 0 and lost spans.
