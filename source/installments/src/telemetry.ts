// Telemetry of InstallmentsService through the OpenTelemetry API only
// (docs/observability-conventions.md). The process registers the SDK (main.ts or tests).
import { context, metrics, propagation, ROOT_CONTEXT, trace, type Attributes, type Context } from '@opentelemetry/api';
import { logs, SeverityNumber } from '@opentelemetry/api-logs';

export const SERVICE = 'InstallmentsService';
export const MESSAGE_VERSION = '0.0.1';
export const FLOW = 'InstallmentPlanCheckout';

export type Outcome = 'success' | 'rejected' | 'error';
export type FlowStep = 'create-installment-plan' | 'reserve-limit' | 'plan-created' | 'plan-rejected';

export const tracer = () => trace.getTracer(SERVICE);
const meter = () => metrics.getMeter(SERVICE);

let instruments: ReturnType<typeof createInstruments> | undefined;
// Stryker disable all: help texts of the instruments, not behaviour
const HELP = {
  processed: { description: 'Commands and queries handled' },
  duration: { unit: 's', description: 'Handling time' },
  published: { description: 'Events published' },
  publishFailures: { description: 'Failed publish attempts (retried by Temporal)' },
  reservations: { description: 'Limit reservations' },
  flowSteps: { description: 'Steps of catalog flows' },
};
// Stryker restore all

function createInstruments() {
  const m = meter();
  return {
    processed: m.createCounter('messaging_messages_processed_total', HELP.processed),
    duration: m.createHistogram('messaging_process_duration_seconds', HELP.duration),
    published: m.createCounter('messaging_messages_published_total', HELP.published),
    publishFailures: m.createCounter('messaging_publish_failures_total', HELP.publishFailures),
    reservations: m.createCounter('installments_limit_reservations_total', HELP.reservations),
    flowSteps: m.createCounter('flow_step_total', HELP.flowSteps),
  };
}

function metricsOf() {
  return (instruments ??= createInstruments());
}

export function countProcessed(message: string, outcome: Outcome, seconds: number): void {
  const labels = { service: SERVICE, message, version: MESSAGE_VERSION, outcome };
  metricsOf().processed.add(1, labels);
  metricsOf().duration.record(seconds, labels);
}

export function countPublished(message: string): void {
  metricsOf().published.add(1, { service: SERVICE, message, version: MESSAGE_VERSION });
}

export function countPublishFailure(message: string): void {
  metricsOf().publishFailures.add(1, { service: SERVICE, message, version: MESSAGE_VERSION });
}

export function countReservation(outcome: 'reserved' | 'rejected'): void {
  metricsOf().reservations.add(1, { service: SERVICE, outcome });
}

export function countFlowStep(step: FlowStep, outcome: Outcome): void {
  metricsOf().flowSteps.add(1, { service: SERVICE, flow: FLOW, step, outcome });
}

const SEVERITY_TEXT: Record<number, string> = {
  [SeverityNumber.INFO]: 'INFO',
  [SeverityNumber.WARN]: 'WARN',
  [SeverityNumber.ERROR]: 'ERROR',
};

/** Structured log line `event` in the active trace context. No personal data in `fields`. */
export function log(severity: SeverityNumber, event: string, fields: Attributes = {}): void {
  logs.getLogger(SERVICE).emit({
    severityNumber: severity,
    severityText: SEVERITY_TEXT[severity] ?? 'INFO',
    body: event,
    attributes: { event, service: SERVICE, ...fields },
  });
}

export { SeverityNumber };

/** W3C trace context of the active span, to pass through the workflow to activities. */
export type TraceCarrier = Record<string, string>;

export function currentCarrier(): TraceCarrier {
  const carrier: TraceCarrier = {};
  propagation.inject(context.active(), carrier);
  return carrier;
}

export function contextFrom(carrier: TraceCarrier): Context {
  return propagation.extract(ROOT_CONTEXT, carrier);
}

export function seconds(startedAt: number): number {
  return (performance.now() - startedAt) / 1000;
}
