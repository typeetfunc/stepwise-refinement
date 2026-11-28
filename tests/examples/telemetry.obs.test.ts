// Harness self-test for observability assertions: spans (parent/child), metric deltas, logs.
import { metrics, SpanKind, trace } from '@opentelemetry/api';
import { logs, SeverityNumber } from '@opentelemetry/api-logs';
import { describe, expect, it } from 'vitest';
import { collectMetrics, logEvents, metricDelta, oneSpan, parentSpanId } from '../harness/telemetry';

describe('harness: telemetry capture', () => {
  it('[example][obs] captures spans, metric deltas and log events', async () => {
    const before = await collectMetrics();
    const tracer = trace.getTracer('example');
    const counter = metrics.getMeter('example').createCounter('example_pings_total');
    const logger = logs.getLogger('example');

    tracer.startActiveSpan('Example process Ping', { kind: SpanKind.CONSUMER }, (parent) => {
      tracer.startActiveSpan('Example publish Pong', { kind: SpanKind.PRODUCER }, (child) => {
        counter.add(1, { outcome: 'success' });
        logger.emit({
          severityNumber: SeverityNumber.INFO,
          body: 'pong',
          attributes: { event: 'example.ponged', pingId: 'p-1' },
        });
        child.end();
      });
      parent.end();
    });

    const parent = oneSpan('Example process Ping');
    const child = oneSpan('Example publish Pong');
    expect(child.kind).toBe(SpanKind.PRODUCER);
    expect(parentSpanId(child)).toBe(parent.spanContext().spanId);
    expect(await metricDelta(before, 'example_pings_total', { outcome: 'success' })).toBe(1);
    const [log] = logEvents('example.ponged', { pingId: 'p-1' });
    expect(log?.severityNumber).toBe(SeverityNumber.INFO);
    expect(log?.spanContext?.traceId).toBe(child.spanContext().traceId);
  });
});
