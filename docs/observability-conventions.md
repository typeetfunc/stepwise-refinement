# Observability conventions

Every feature or change in logic must produce **logs, traces and metrics**. A change to a
flow in the event catalog (`events/`) must be visible as a change in metrics and traces.
These conventions are checked by the white-box tests written by `/tests-from-events`.

`/pipeline-init` fills in the stack-specific part (SDK, exporters, backend) at the end of
this file.

## Standard

- Use **OpenTelemetry** (traces, metrics, logs) with the
  [semantic conventions](https://opentelemetry.io/docs/specs/semconv/), in particular the
  messaging conventions for Kafka / brokers.
- Propagate trace context through every message (W3C `traceparent` in message headers),
  so a whole catalog flow is one trace.

## Mapping from the event catalog

| Catalog resource | Span | Metric | Log |
|------------------|------|--------|-----|
| command / query handled by a service | `<Service> process <Message>` (consumer / server) | `messaging_messages_processed_total{service, message, version, outcome}` and duration histogram `messaging_process_duration_seconds` | INFO on success, WARN/ERROR on failure, with message id and business keys |
| event published | `<Service> publish <Message>` (producer) | `messaging_messages_published_total{service, message, version}` | DEBUG/INFO with message id |
| event consumed | `<Service> process <Message>` (consumer), linked to the producer span | `messaging_messages_processed_total{...}` | as above |
| flow (catalog `flows`) | root span `flow <FlowId>` or a `flow.id` attribute on every span of the flow | `flow_step_total{flow, step, outcome}` | — |
| business rule / domain decision | span event or attribute | domain counter, e.g. `limits_reservations_total{outcome="rejected"}` | INFO with reason |

Labels: `service`, `message`, `version` (catalog version), `outcome` (`success` / `rejected`
/ `error`), `flow`, `step`. Never put ids or amounts in metric labels; put them in logs and
span attributes.

## Logs

- Structured (JSON), one event name per log line (`event: installment_plan.created`).
- Always include `trace_id`, `span_id`, `service`, and the business keys of the scenario.
- No personal data or secrets.

## What tests check

For every RFC scenario `UC-<task-id>-NN.M` there are two tests:

- **black-box** — checks the observable result (API response, state, published messages);
- **white-box (observability)** — checks the required logs, spans (names, parent/child,
  attributes, status) and metric deltas listed in the RFC *Observability* table.

## Stack specifics

_Filled in by `/pipeline-init`._
