// EX-1 broker outage (UC-EX-1-03.1): black-box and observability test. The file has its own
// Redpanda, where the topic does not exist at first (the service never creates topics), so
// no other test is affected. Temporal's activity retry publishes the plan once the topic exists.
import { SpanStatusCode } from '@opentelemetry/api';
import { SeverityNumber } from '@opentelemetry/api-logs';
import type { StartedRedpandaContainer } from '@testcontainers/redpanda';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRedpanda } from '../harness/infra';
import { ensureTopics, kafkaClient } from '../harness/kafka';
import { collectMetrics, logEvents, metricDelta, oneSpan, parentSpanId, spansNamed } from '../harness/telemetry';
import { eventually, InstallmentsSystem, planBody, TOPIC } from './system';

const SERVICE = 'InstallmentsService';
const S = `${SERVICE} process CreateInstallmentPlan`;
const PUBLISH = `${SERVICE} publish InstallmentPlanCreated`;
const OUTAGE_TIMEOUT = 120_000;

let redpanda: StartedRedpandaContainer;
let system: InstallmentsSystem;

beforeAll(async () => {
  redpanda = await startRedpanda();
  system = new InstallmentsSystem(() => 100000, {
    kafkaBrokers: [redpanda.getBootstrapServers()],
    recordEvents: false, // recording would create the topic
  });
  await system.start();
}, OUTAGE_TIMEOUT);

afterAll(async () => {
  await system?.stop();
  await redpanda?.stop();
}, OUTAGE_TIMEOUT);

/** Waits until at least one publish attempt for `planId` failed. */
async function firstFailedAttempt(planId: string) {
  return eventually(() => {
    const failed = spansNamed(PUBLISH).filter(
      (s) => s.attributes['plan.id'] === planId && s.status.code === SpanStatusCode.ERROR,
    );
    if (failed.length === 0) throw new Error('no failed publish attempt yet');
    return failed;
  }, 60_000);
}

/** Makes the topic writable and returns the plan's events once published. */
async function restoreTopic(planId: string) {
  await ensureTopics([TOPIC], [redpanda.getBootstrapServers()]);
  await system.events.start(); // reads from the beginning of the new topic
  return system.events.waitFor(planId, 1, 60_000);
}

describe('UC-EX-1-03: Survive an event broker outage', () => {
  // Given customer "c-9" has a limit of 100000
  // And the topic "bnpl.installments.events" cannot be written to
  // When the checkout creates plan "P9" for amountMinor 30000
  // Then the response is 202 with status "PENDING"
  // And GET /installment-plans/P9 stays "PENDING" while the topic cannot be written to
  // When the topic can be written to again
  // Then exactly one InstallmentPlanCreated is published for "P9"
  // And GET /installment-plans/P9 returns status "ACTIVE"
  // And the limit of "c-9" is reserved once (30000)
  it(
    '[UC-EX-1-03.1][bb] plan accepted during a broker outage is published once the broker is back',
    async () => {
      const body = planBody({ customerId: 'c-9', amountMinor: 30000 });

      expect(await system.createPlan(body)).toEqual({ status: 202, body: { planId: body.planId, status: 'PENDING' } });
      await firstFailedAttempt(body.planId);
      expect((await system.getPlan(body.planId)).body['status']).toBe('PENDING');

      const events = await restoreTopic(body.planId);
      expect(events).toHaveLength(1);
      expect((await system.outcomeEvent(body.planId)).name).toBe('InstallmentPlanCreated');
      await system.waitForStatus(body.planId, 'ACTIVE', 30_000);
      expect(await system.events.settled(body.planId, 1_000)).toHaveLength(1);

      // reserved once: 70000 of the 100000 are still available
      const rest = planBody({ customerId: 'c-9', amountMinor: 70000 });
      await system.createPlan(rest);
      expect((await system.outcomeEvent(rest.planId)).name).toBe('InstallmentPlanCreated');
    },
    OUTAGE_TIMEOUT,
  );

  it(
    '[UC-EX-1-03.1][obs] failed attempts are ERROR spans with exceptions, ERROR logs and a failure count',
    async () => {
      // the topic exists after the bb test, so delete it to start a new outage
      const admin = kafkaClient('tests-admin', [redpanda.getBootstrapServers()]).admin();
      await admin.connect();
      await admin.deleteTopics({ topics: [TOPIC] });
      await admin.disconnect();
      await system.events.stop();

      const before = await collectMetrics();
      const body = planBody({ customerId: 'c-10', amountMinor: 30000 });
      await system.createPlan(body);
      const failed = await firstFailedAttempt(body.planId);
      await restoreTopic(body.planId);
      await eventually(() => {
        const ok = spansNamed(PUBLISH).filter(
          (s) => s.attributes['plan.id'] === body.planId && s.status.code !== SpanStatusCode.ERROR,
        );
        if (ok.length !== 1) throw new Error('no successful publish span yet');
      }, 30_000);

      const root = oneSpan(S, { 'plan.id': body.planId });
      for (const attempt of failed) {
        expect(parentSpanId(attempt)).toBe(root.spanContext().spanId);
        expect(attempt.events.some((e) => e.name === 'exception')).toBe(true);
      }
      expect(spansNamed(`${SERVICE} reserveLimit`).filter((s) => s.attributes['plan.id'] === body.planId)).toHaveLength(
        1,
      );
      const errors = logEvents('activity.failed', { 'plan.id': body.planId, activity: PUBLISH });
      expect(errors.length).toBeGreaterThanOrEqual(1);
      for (const log of errors) {
        expect(log.severityNumber).toBe(SeverityNumber.ERROR);
        expect(typeof log.attributes['error.type']).toBe('string');
        expect(log.spanContext?.traceId).toBe(root.spanContext().traceId);
      }
      const labels = { service: SERVICE, message: 'InstallmentPlanCreated', version: '0.0.1' };
      expect(await metricDelta(before, 'messaging_publish_failures_total', labels)).toBeGreaterThanOrEqual(1);
      expect(await metricDelta(before, 'messaging_messages_published_total', labels)).toBe(1);
      expect(
        await metricDelta(before, 'installments_limit_reservations_total', { service: SERVICE, outcome: 'reserved' }),
      ).toBe(1);
      expect(
        await metricDelta(before, 'flow_step_total', {
          flow: 'InstallmentPlanCheckout',
          step: 'plan-created',
          outcome: 'success',
        }),
      ).toBe(1);
    },
    OUTAGE_TIMEOUT,
  );
});
