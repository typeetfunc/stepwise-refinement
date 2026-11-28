// In-memory telemetry capture for observability ([obs]) tests.
// The system under test uses only the OpenTelemetry API (@opentelemetry/api, api-logs);
// this module registers SDK providers with in-memory exporters as the global ones.
import { context, metrics, propagation, trace, type Attributes } from '@opentelemetry/api';
import { logs } from '@opentelemetry/api-logs';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
  type ReadableLogRecord,
} from '@opentelemetry/sdk-logs';
import {
  AggregationTemporality,
  DataPointType,
  MeterProvider,
  MetricReader,
  type ResourceMetrics,
} from '@opentelemetry/sdk-metrics';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';

/** Pull-based reader: tests call collect() before and after a scenario and compare. */
class TestMetricReader extends MetricReader {
  constructor() {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.CUMULATIVE });
  }
  protected override async onForceFlush(): Promise<void> {}
  protected override async onShutdown(): Promise<void> {}
}

const spanExporter = new InMemorySpanExporter();
const logExporter = new InMemoryLogRecordExporter();
const metricReader = new TestMetricReader();
let installed = false;

export function installTelemetry(): void {
  if (installed) return;
  installed = true;
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spanExporter)] }));
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [metricReader] }));
  logs.setGlobalLoggerProvider(
    new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: logExporter })] }),
  );
}

export function resetTelemetry(): void {
  spanExporter.reset();
  logExporter.reset();
}

// ---- spans -------------------------------------------------------------------------

export function finishedSpans(): ReadableSpan[] {
  return spanExporter.getFinishedSpans();
}

export function spansNamed(name: string): ReadableSpan[] {
  return finishedSpans().filter((s) => s.name === name);
}

/** The only finished span with this name whose attributes include `where`. Fails otherwise. */
export function oneSpan(name: string, where: Attributes = {}): ReadableSpan {
  const found = spansNamed(name).filter((s) => matches(s.attributes, where));
  if (found.length !== 1) {
    const names = finishedSpans().map((s) => s.name);
    throw new Error(
      `expected 1 span "${name}" ${JSON.stringify(where)}, got ${found.length}; spans: ${names.join(', ')}`,
    );
  }
  return found[0]!;
}

export function parentSpanId(span: ReadableSpan): string | undefined {
  return span.parentSpanContext?.spanId;
}

// ---- metrics -----------------------------------------------------------------------

export type MetricSnapshot = ResourceMetrics;

export async function collectMetrics(): Promise<MetricSnapshot> {
  const { resourceMetrics, errors } = await metricReader.collect();
  if (errors.length) throw new AggregateError(errors, 'metric collection failed');
  return resourceMetrics;
}

/**
 * Sum of counter points (or histogram sample counts) of `name` whose labels include
 * `labels`. Use `metricDelta` in tests: values are cumulative over the whole test file.
 */
export function metricValue(snapshot: MetricSnapshot, name: string, labels: Attributes = {}): number {
  let total = 0;
  for (const scope of snapshot.scopeMetrics) {
    for (const metric of scope.metrics) {
      if (metric.descriptor.name !== name) continue;
      for (const point of metric.dataPoints) {
        if (!matches(point.attributes, labels)) continue;
        if (metric.dataPointType === DataPointType.HISTOGRAM) {
          total += (point.value as { count: number }).count;
        } else {
          total += point.value as number;
        }
      }
    }
  }
  return total;
}

/** Sum of the recorded values of histogram `name` (for example total seconds) over points matching `labels`. */
export function histogramSum(snapshot: MetricSnapshot, name: string, labels: Attributes = {}): number {
  let total = 0;
  for (const scope of snapshot.scopeMetrics) {
    for (const metric of scope.metrics) {
      if (metric.descriptor.name !== name || metric.dataPointType !== DataPointType.HISTOGRAM) continue;
      for (const point of metric.dataPoints) {
        if (matches(point.attributes, labels)) total += (point.value as { sum?: number }).sum ?? 0;
      }
    }
  }
  return total;
}

/** Label sets (attributes) used by any point of `name`, to check for forbidden labels. */
export function metricLabelSets(snapshot: MetricSnapshot, name: string): Attributes[] {
  return snapshot.scopeMetrics.flatMap((s) =>
    s.metrics.filter((m) => m.descriptor.name === name).flatMap((m) => m.dataPoints.map((p) => p.attributes)),
  );
}

export async function metricDelta(before: MetricSnapshot, name: string, labels: Attributes = {}): Promise<number> {
  const after = await collectMetrics();
  return metricValue(after, name, labels) - metricValue(before, name, labels);
}

// ---- logs --------------------------------------------------------------------------

export function logRecords(): ReadableLogRecord[] {
  return logExporter.getFinishedLogRecords();
}

/** Log records with `attributes.event === event` whose attributes include `where`. */
export function logEvents(event: string, where: Attributes = {}): ReadableLogRecord[] {
  return logRecords().filter((r) => r.attributes['event'] === event && matches(r.attributes, where));
}

// ---- helpers -----------------------------------------------------------------------

function matches(actual: Readonly<Record<string, unknown>>, expected: Attributes): boolean {
  return Object.entries(expected).every(([k, v]) => actual[k] === v);
}
