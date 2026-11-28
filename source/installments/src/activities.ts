// Activities: every side effect of the checkout flow, each in its own span, child of the
// HTTP request span through the trace carrier passed by the workflow.
import { SpanKind, SpanStatusCode, type Span } from '@opentelemetry/api';
import type { Producer } from 'kafkajs';
import type { LimitsLedger } from './domain/ledger';
import { buildSchedule } from './domain/schedule';
import type { CreateInstallmentPlan, Installment, ReservationOutcome } from './domain/types';
import {
  contextFrom,
  countFlowStep,
  countPublished,
  countPublishFailure,
  countReservation,
  currentCarrier,
  log,
  MESSAGE_VERSION,
  SERVICE,
  SeverityNumber,
  tracer,
  type TraceCarrier,
} from './telemetry';

export interface ActivityDeps {
  ledger: LimitsLedger;
  producer: Producer;
  topic: string;
}

async function inSpan<T>(
  name: string,
  kind: SpanKind,
  carrier: TraceCarrier,
  attributes: Record<string, string>,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  return tracer().startActiveSpan(name, { kind, attributes }, contextFrom(carrier), async (span) => {
    try {
      return await fn(span);
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error).message });
      log(SeverityNumber.ERROR, 'activity.failed', {
        'plan.id': attributes['plan.id'] ?? '',
        activity: name,
        'error.type': (err as Error).name,
      });
      throw err;
    } finally {
      span.end();
    }
  });
}

export function createActivities(deps: ActivityDeps) {
  /** Publishes `payload` in a PRODUCER span; `published` runs inside the span (logs, step metrics). */
  async function publish(
    name: string,
    request: CreateInstallmentPlan,
    payload: object,
    carrier: TraceCarrier,
    published: () => void,
  ) {
    const attributes = {
      'plan.id': request.planId,
      'messaging.system': 'kafka',
      'messaging.destination.name': deps.topic,
      'messaging.operation.type': 'send',
      'messaging.message.name': name,
      'messaging.message.version': MESSAGE_VERSION,
    };
    await inSpan(`${SERVICE} publish ${name}`, SpanKind.PRODUCER, carrier, attributes, async () => {
      try {
        await deps.producer.send({
          topic: deps.topic,
          messages: [{ key: request.planId, value: JSON.stringify(payload), headers: currentCarrier() }],
        });
      } catch (err) {
        countPublishFailure(name); // the activity fails and Temporal retries it (UC-EX-1-03.1)
        throw err;
      }
      countPublished(name);
      published();
    });
  }

  return {
    async reserveLimit(request: CreateInstallmentPlan, carrier: TraceCarrier): Promise<ReservationOutcome> {
      const attributes = { 'plan.id': request.planId, 'customer.id': request.customerId };
      return inSpan(`${SERVICE} reserveLimit`, SpanKind.INTERNAL, carrier, attributes, async (span) => {
        const outcome = deps.ledger.reserve(request.planId, request.customerId, request.amountMinor);
        span.setAttribute('limit.outcome', outcome);
        countReservation(outcome);
        countFlowStep('reserve-limit', outcome === 'reserved' ? 'success' : 'rejected');
        if (outcome === 'reserved') {
          log(SeverityNumber.INFO, 'limit.reserved', { 'plan.id': request.planId, 'customer.id': request.customerId });
        } else {
          log(SeverityNumber.INFO, 'limit.rejected', { 'plan.id': request.planId, reason: 'LIMIT_EXCEEDED' });
        }
        return outcome;
      });
    },

    /** `requestedAt` comes from the workflow, so every retry publishes the same payload (R-source-001). */
    async publishPlanCreated(
      request: CreateInstallmentPlan,
      carrier: TraceCarrier,
      requestedAt: string,
    ): Promise<Installment[]> {
      const createdAt = new Date(requestedAt);
      const installments = buildSchedule(request.amountMinor, request.installmentsCount, createdAt);
      const { planId, customerId, orderId, amountMinor, currency } = request;
      const payload = {
        planId,
        customerId,
        orderId,
        amountMinor,
        currency,
        installments,
        createdAt: requestedAt,
      };
      await publish('InstallmentPlanCreated', request, payload, carrier, () => {
        countFlowStep('plan-created', 'success');
        log(SeverityNumber.INFO, 'installment_plan.created', {
          'plan.id': planId,
          'installments.count': installments.length,
        });
      });
      return installments;
    },

    async publishPlanRejected(
      request: CreateInstallmentPlan,
      carrier: TraceCarrier,
      requestedAt: string,
    ): Promise<void> {
      const { planId, customerId, orderId, amountMinor, currency } = request;
      const reason = 'LIMIT_EXCEEDED';
      const payload = {
        planId,
        customerId,
        orderId,
        amountMinor,
        currency,
        reason,
        rejectedAt: requestedAt,
      };
      await publish('InstallmentPlanRejected', request, payload, carrier, () => {
        countFlowStep('plan-rejected', 'success');
        log(SeverityNumber.INFO, 'installment_plan.rejected', { 'plan.id': planId, reason });
      });
    },
  };
}

export type Activities = ReturnType<typeof createActivities>;
