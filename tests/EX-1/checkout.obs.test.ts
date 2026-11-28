// EX-1 observability tests: for every RFC scenario, the logs, spans and metric deltas from
// the RFC "Observability" table. Same Given / When as the black-box tests.
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { SeverityNumber } from '@opentelemetry/api-logs';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  collectMetrics,
  histogramSum,
  finishedSpans,
  logEvents,
  logRecords,
  metricDelta,
  metricLabelSets,
  oneSpan,
  parentSpanId,
  spansNamed,
  type MetricSnapshot,
} from '../harness/telemetry';
import { eventually, InstallmentsSystem, planBody, TOPIC } from './system';

const SERVICE = 'InstallmentsService';
const VERSION = '0.0.1';
const FLOW = 'InstallmentPlanCheckout';
const S = `${SERVICE} process CreateInstallmentPlan`;
const RESERVE = `${SERVICE} reserveLimit`;
const PUBLISH_CREATED = `${SERVICE} publish InstallmentPlanCreated`;
const PUBLISH_REJECTED = `${SERVICE} publish InstallmentPlanRejected`;
const ALLOWED_LABELS = new Set(['service', 'message', 'version', 'outcome', 'flow', 'step']);

const LIMITS: Record<string, number> = {
  'c-1': 100000,
  'c-2': 100000,
  'c-3': 20000,
  'c-4': 50000,
  'c-5': 50000,
  'c-7': 100000,
  'c-8': 100000,
};

const system = new InstallmentsSystem((id) => LIMITS[id]);
beforeAll(() => system.start());
afterAll(() => system.stop());

const processed = (message: string, outcome: string) => ({ service: SERVICE, message, version: VERSION, outcome });
const published = (message: string) => ({ service: SERVICE, message, version: VERSION });
const step = (name: string, outcome: string) => ({ flow: FLOW, step: name, outcome });

function serverSpan(planId: string, where: Record<string, unknown> = {}): ReadableSpan {
  return oneSpan(S, { 'plan.id': planId, ...(where as Record<string, string>) });
}

function expectChildOf(child: ReadableSpan, parent: ReadableSpan): void {
  expect(child.spanContext().traceId).toBe(parent.spanContext().traceId);
  expect(parentSpanId(child)).toBe(parent.spanContext().spanId);
}

function warningsFor(planId: string) {
  return logRecords().filter(
    (r) => r.attributes['plan.id'] === planId && (r.severityNumber ?? 0) >= SeverityNumber.WARN,
  );
}

function expectOnlyAllowedLabels(snapshot: MetricSnapshot): void {
  for (const name of [
    'messaging_messages_processed_total',
    'messaging_messages_published_total',
    'installments_limit_reservations_total',
    'flow_step_total',
  ]) {
    for (const labels of metricLabelSets(snapshot, name)) {
      for (const key of Object.keys(labels)) expect(ALLOWED_LABELS, `${name} label ${key}`).toContain(key);
    }
  }
}

/** Creates a plan and waits until its outcome event is published and its spans ended. */
async function createAndWait(body: ReturnType<typeof planBody>, publishSpan: string) {
  await system.createPlan(body);
  const event = await system.outcomeEvent(body.planId);
  await eventually(() => oneSpan(publishSpan, { 'plan.id': body.planId }));
  return event;
}

async function expectCreatedTelemetry(planId: string, count: number, before: MetricSnapshot) {
  const event = system.events.messages.find((m) => m.key === planId)!;
  const root = serverSpan(planId);
  expect(root.kind).toBe(SpanKind.SERVER);
  expect(root.attributes['http.response.status_code']).toBe(202);
  expect(root.attributes['http.request.method']).toBe('POST');
  expect(root.attributes['url.path']).toBe('/installment-plans');
  expect(root.status.code).not.toBe(SpanStatusCode.ERROR);

  const reserve = oneSpan(RESERVE, { 'plan.id': planId });
  expect(reserve.kind).toBe(SpanKind.INTERNAL);
  expect(reserve.attributes['limit.outcome']).toBe('reserved');
  expectChildOf(reserve, root);

  const publish = oneSpan(PUBLISH_CREATED, { 'plan.id': planId });
  expect(publish.kind).toBe(SpanKind.PRODUCER);
  expect(publish.attributes).toMatchObject({
    'messaging.system': 'kafka',
    'messaging.destination.name': TOPIC,
    'messaging.operation.type': 'send',
    'messaging.message.name': 'InstallmentPlanCreated',
    'messaging.message.version': VERSION,
  });
  expectChildOf(publish, root);
  expect(event.headers['traceparent']).toContain(root.spanContext().traceId);
  expect(spansNamed(PUBLISH_REJECTED).filter((s) => s.attributes['plan.id'] === planId)).toHaveLength(0);

  const [requested] = logEvents('installment_plan.requested', { 'plan.id': planId });
  expect(requested?.severityNumber).toBe(SeverityNumber.INFO);
  expect(requested?.severityText).toBe('INFO');
  expect(requested?.attributes['service']).toBe(SERVICE);
  expect(typeof requested?.attributes['customer.id']).toBe('string');
  expect(requested?.spanContext?.traceId).toBe(root.spanContext().traceId);
  const [reserved] = logEvents('limit.reserved', { 'plan.id': planId });
  expect(reserved?.severityNumber).toBe(SeverityNumber.INFO);
  expect(reserved?.spanContext?.traceId).toBe(root.spanContext().traceId);
  const [created] = logEvents('installment_plan.created', { 'plan.id': planId, 'installments.count': count });
  expect(created?.severityNumber).toBe(SeverityNumber.INFO);
  expect(created?.attributes['service']).toBe(SERVICE);
  expect(created?.spanContext?.traceId).toBe(root.spanContext().traceId);
  expect(warningsFor(planId)).toEqual([]);

  expect(
    await metricDelta(before, 'messaging_messages_processed_total', processed('CreateInstallmentPlan', 'success')),
  ).toBe(1);
  expect(
    await metricDelta(before, 'messaging_process_duration_seconds', {
      service: SERVICE,
      message: 'CreateInstallmentPlan',
    }),
  ).toBe(1);
  // the histogram records seconds: one request takes more than 0 and less than 5 seconds
  const seconds =
    histogramSum(await collectMetrics(), 'messaging_process_duration_seconds') -
    histogramSum(before, 'messaging_process_duration_seconds');
  expect(seconds).toBeGreaterThan(0);
  expect(seconds).toBeLessThan(5);
  expect(
    await metricDelta(before, 'installments_limit_reservations_total', { service: SERVICE, outcome: 'reserved' }),
  ).toBe(1);
  expect(
    await metricDelta(before, 'installments_limit_reservations_total', { service: SERVICE, outcome: 'rejected' }),
  ).toBe(0);
  expect(await metricDelta(before, 'messaging_messages_published_total', published('InstallmentPlanCreated'))).toBe(1);
  expect(await metricDelta(before, 'messaging_messages_published_total', published('InstallmentPlanRejected'))).toBe(0);
  expect(await metricDelta(before, 'flow_step_total', step('create-installment-plan', 'success'))).toBe(1);
  expect(await metricDelta(before, 'flow_step_total', step('reserve-limit', 'success'))).toBe(1);
  expect(await metricDelta(before, 'flow_step_total', step('plan-created', 'success'))).toBe(1);
  expect(await metricDelta(before, 'flow_step_total', { flow: FLOW, step: 'plan-rejected' })).toBe(0);
  expectOnlyAllowedLabels(await collectMetrics());
}

async function expectRejectedTelemetry(planId: string, before: MetricSnapshot) {
  const event = system.events.messages.find((m) => m.key === planId)!;
  const root = serverSpan(planId);
  expect(root.attributes['http.response.status_code']).toBe(202);

  const reserve = oneSpan(RESERVE, { 'plan.id': planId });
  expect(reserve.attributes['limit.outcome']).toBe('rejected');
  expect(reserve.status.code).toBe(SpanStatusCode.UNSET);
  expectChildOf(reserve, root);

  const publish = oneSpan(PUBLISH_REJECTED, { 'plan.id': planId });
  expect(publish.kind).toBe(SpanKind.PRODUCER);
  expect(publish.attributes).toMatchObject({
    'messaging.system': 'kafka',
    'messaging.destination.name': TOPIC,
    'messaging.message.name': 'InstallmentPlanRejected',
    'messaging.message.version': VERSION,
  });
  expectChildOf(publish, root);
  expect(event.headers['traceparent']).toContain(root.spanContext().traceId);
  expect(spansNamed(PUBLISH_CREATED).filter((s) => s.attributes['plan.id'] === planId)).toHaveLength(0);

  expect(logEvents('installment_plan.requested', { 'plan.id': planId })).toHaveLength(1);
  const [limitRejected] = logEvents('limit.rejected', { 'plan.id': planId, reason: 'LIMIT_EXCEEDED' });
  expect(limitRejected?.severityNumber).toBe(SeverityNumber.INFO);
  const [planRejected] = logEvents('installment_plan.rejected', { 'plan.id': planId, reason: 'LIMIT_EXCEEDED' });
  expect(planRejected?.severityNumber).toBe(SeverityNumber.INFO);
  expect(planRejected?.spanContext?.traceId).toBe(root.spanContext().traceId);
  expect(
    logRecords().filter((r) => r.attributes['plan.id'] === planId && (r.severityNumber ?? 0) >= SeverityNumber.ERROR),
  ).toEqual([]);

  expect(
    await metricDelta(before, 'installments_limit_reservations_total', { service: SERVICE, outcome: 'rejected' }),
  ).toBe(1);
  expect(
    await metricDelta(before, 'installments_limit_reservations_total', { service: SERVICE, outcome: 'reserved' }),
  ).toBe(0);
  expect(await metricDelta(before, 'messaging_messages_published_total', published('InstallmentPlanRejected'))).toBe(1);
  expect(await metricDelta(before, 'messaging_messages_published_total', published('InstallmentPlanCreated'))).toBe(0);
  expect(await metricDelta(before, 'flow_step_total', step('reserve-limit', 'rejected'))).toBe(1);
  expect(await metricDelta(before, 'flow_step_total', step('plan-rejected', 'success'))).toBe(1);
  expect(await metricDelta(before, 'flow_step_total', { flow: FLOW, step: 'plan-created' })).toBe(0);
  expectOnlyAllowedLabels(await collectMetrics());
}

describe('UC-EX-1-01: Create an installment plan — telemetry', () => {
  it('[UC-EX-1-01.1][obs] created plan: one trace, reservation and publish metrics, info logs', async () => {
    const before = await collectMetrics();
    const body = planBody({ customerId: 'c-1', amountMinor: 30000, installmentsCount: 3 });
    await createAndWait(body, PUBLISH_CREATED);
    await expectCreatedTelemetry(body.planId, 3, before);

    // Then GET /installment-plans/P1 returns the plan: a GetInstallmentPlan span and a success count
    const beforeGet = await collectMetrics();
    await system.waitForStatus(body.planId, 'ACTIVE');
    const get = spansNamed(`${SERVICE} process GetInstallmentPlan`)
      .filter((s) => s.attributes['plan.id'] === body.planId)
      .at(-1);
    expect(get?.kind).toBe(SpanKind.SERVER);
    expect(get?.attributes['http.response.status_code']).toBe(200);
    expect(get?.attributes['error.type']).toBeUndefined();
    expect(
      await metricDelta(beforeGet, 'messaging_messages_processed_total', processed('GetInstallmentPlan', 'success')),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await metricDelta(beforeGet, 'messaging_messages_processed_total', processed('GetInstallmentPlan', 'rejected')),
    ).toBe(0);
  });

  it('[UC-EX-1-01.2][obs] uneven split: same telemetry as a created plan', async () => {
    const before = await collectMetrics();
    const body = planBody({ customerId: 'c-2', amountMinor: 10000, installmentsCount: 3 });
    await createAndWait(body, PUBLISH_CREATED);
    await expectCreatedTelemetry(body.planId, 3, before);
  });

  it('[UC-EX-1-01.3][obs] rejected plan: reservation rejected (not an error), rejection published', async () => {
    const before = await collectMetrics();
    const body = planBody({ customerId: 'c-3', amountMinor: 30000 });
    await createAndWait(body, PUBLISH_REJECTED);
    await expectRejectedTelemetry(body.planId, before);
  });

  it('[UC-EX-1-01.4][obs] limit used by an earlier plan: second plan shows rejection telemetry', async () => {
    await createAndWait(planBody({ customerId: 'c-4', amountMinor: 30000 }), PUBLISH_CREATED);
    const before = await collectMetrics();
    const second = planBody({ customerId: 'c-4', amountMinor: 30000 });
    await createAndWait(second, PUBLISH_REJECTED);
    await expectRejectedTelemetry(second.planId, before);
  });

  it('[UC-EX-1-01.5][obs] amount equal to the available limit: created telemetry with 6 installments', async () => {
    await createAndWait(planBody({ customerId: 'c-5', amountMinor: 20000 }), PUBLISH_CREATED);
    const before = await collectMetrics();
    const second = planBody({ customerId: 'c-5', amountMinor: 30000, installmentsCount: 6 });
    await createAndWait(second, PUBLISH_CREATED);
    await expectCreatedTelemetry(second.planId, 6, before);
  });

  it('[UC-EX-1-01.6][obs] invalid request: 400 span, WARN with field names only, rejected outcome, no activity', async () => {
    const before = await collectMetrics();
    const body = { ...planBody({ customerId: 'c-1' }), installmentsCount: 5, amountMinor: 999 };

    const res = await system.createPlan(body);

    expect(res.status).toBe(400);
    const root = oneSpan(S, { 'http.response.status_code': 400, 'plan.id': body.planId });
    expect(root.kind).toBe(SpanKind.SERVER);
    expect(root.attributes['error.type']).toBe('VALIDATION_FAILED');
    expect(root.status.code).toBe(SpanStatusCode.UNSET);
    const children = finishedSpans().filter(
      (s) => s.spanContext().traceId === root.spanContext().traceId && s !== root,
    );
    expect(children.map((s) => s.name)).toEqual([]);
    const [warn] = logEvents('installment_plan.validation_failed');
    expect(warn?.severityNumber).toBe(SeverityNumber.WARN);
    expect(warn?.severityText).toBe('WARN');
    expect(warn?.attributes['fields']).toBe('amountMinor,installmentsCount');
    expect(JSON.stringify(warn?.attributes)).not.toContain('999');
    expect(
      await metricDelta(before, 'messaging_messages_processed_total', processed('CreateInstallmentPlan', 'rejected')),
    ).toBe(1);
    expect(
      await metricDelta(before, 'messaging_messages_processed_total', processed('CreateInstallmentPlan', 'success')),
    ).toBe(0);
    expect(await metricDelta(before, 'flow_step_total', step('create-installment-plan', 'rejected'))).toBe(1);
    expect(await metricDelta(before, 'flow_step_total', { flow: FLOW, step: 'reserve-limit' })).toBe(0);
    expect(await metricDelta(before, 'installments_limit_reservations_total')).toBe(0);
    expect(await metricDelta(before, 'messaging_messages_published_total')).toBe(0);
  });

  it('[UC-EX-1-01.6][obs] a non-string planId is not put on the span', async () => {
    await system.createPlan({ ...planBody({ customerId: 'c-1' }), planId: 42 });
    const root = spansNamed(S)
      .filter((s) => s.attributes['http.response.status_code'] === 400)
      .at(-1);
    expect(root).toBeDefined();
    expect(root?.attributes['plan.id']).toBeUndefined();
  });

  it('[UC-EX-1-01.7][obs] duplicate request: second span marked duplicate, no new activity, one publish', async () => {
    const before = await collectMetrics();
    const body = planBody({ customerId: 'c-7', amountMinor: 30000 });
    await createAndWait(body, PUBLISH_CREATED);
    await system.waitForStatus(body.planId, 'ACTIVE');

    await system.createPlan(body);
    await system.events.settled(body.planId, 500);

    const roots = spansNamed(S).filter((s) => s.attributes['plan.id'] === body.planId);
    expect(roots).toHaveLength(2);
    const duplicate = roots.find((s) => s.attributes['plan.duplicate'] === true);
    expect(duplicate?.attributes['http.response.status_code']).toBe(202);
    const dupChildren = finishedSpans().filter((s) => parentSpanId(s) === duplicate?.spanContext().spanId);
    expect(dupChildren).toEqual([]);
    expect(spansNamed(RESERVE).filter((s) => s.attributes['plan.id'] === body.planId)).toHaveLength(1);
    const [dupLog] = logEvents('installment_plan.duplicate', { 'plan.id': body.planId });
    expect(dupLog?.severityNumber).toBe(SeverityNumber.INFO);
    expect(
      await metricDelta(before, 'messaging_messages_processed_total', processed('CreateInstallmentPlan', 'success')),
    ).toBe(2);
    expect(await metricDelta(before, 'messaging_messages_published_total', published('InstallmentPlanCreated'))).toBe(
      1,
    );
    expect(
      await metricDelta(before, 'installments_limit_reservations_total', { service: SERVICE, outcome: 'reserved' }),
    ).toBe(1);
  });

  it('[UC-EX-1-01.8][obs] conflicting request: 409 span with error type, WARN, rejected outcome', async () => {
    const body = planBody({ customerId: 'c-8', amountMinor: 30000 });
    await createAndWait(body, PUBLISH_CREATED);
    const before = await collectMetrics();

    await system.createPlan({ ...body, amountMinor: 40000 });

    const conflict = oneSpan(S, { 'plan.id': body.planId, 'http.response.status_code': 409 });
    expect(conflict.attributes['error.type']).toBe('PLAN_ID_CONFLICT');
    const [warn] = logEvents('installment_plan.conflict', { 'plan.id': body.planId });
    expect(warn?.severityNumber).toBe(SeverityNumber.WARN);
    expect(
      await metricDelta(before, 'messaging_messages_processed_total', processed('CreateInstallmentPlan', 'rejected')),
    ).toBe(1);
    expect(await metricDelta(before, 'messaging_messages_published_total')).toBe(0);
    expect(await metricDelta(before, 'installments_limit_reservations_total')).toBe(0);
  });
});

describe('UC-EX-1-02: Get the plan status — telemetry', () => {
  it('[UC-EX-1-02.1][obs] unknown plan: 404 span, info log, rejected outcome', async () => {
    const before = await collectMetrics();
    const planId = crypto.randomUUID();

    await system.getPlan(planId);

    const span = oneSpan(`${SERVICE} process GetInstallmentPlan`, { 'plan.id': planId });
    expect(span.kind).toBe(SpanKind.SERVER);
    expect(span.attributes['http.response.status_code']).toBe(404);
    expect(span.attributes['error.type']).toBe('PLAN_NOT_FOUND');
    const [log] = logEvents('installment_plan.not_found', { 'plan.id': planId });
    expect(log?.severityNumber).toBe(SeverityNumber.INFO);
    expect(
      await metricDelta(before, 'messaging_messages_processed_total', processed('GetInstallmentPlan', 'rejected')),
    ).toBe(1);
  });
});
