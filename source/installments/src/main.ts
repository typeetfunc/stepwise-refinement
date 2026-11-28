// Process entry point: registers the OpenTelemetry SDK and starts InstallmentsService.
// Run: npx tsx source/installments/src/main.ts (see source/README.md for the environment).
// Exporters print to stdout; switching to OTLP needs the OTLP exporter packages (not installed yet).
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import { logs } from '@opentelemetry/api-logs';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ConsoleLogRecordExporter, LoggerProvider, BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { ConsoleMetricExporter, MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { BasicTracerProvider, BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base';
import { startApp } from './app';
import { SERVICE } from './telemetry';

const resource = resourceFromAttributes({ 'service.name': SERVICE });
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());
const tracerProvider = new BasicTracerProvider({
  resource,
  spanProcessors: [new BatchSpanProcessor(new ConsoleSpanExporter())],
});
trace.setGlobalTracerProvider(tracerProvider);
const meterProvider = new MeterProvider({
  resource,
  readers: [new PeriodicExportingMetricReader({ exporter: new ConsoleMetricExporter(), exportIntervalMillis: 60_000 })],
});
metrics.setGlobalMeterProvider(meterProvider);
const loggerProvider = new LoggerProvider({
  resource,
  processors: [new BatchLogRecordProcessor({ exporter: new ConsoleLogRecordExporter() })],
});
logs.setGlobalLoggerProvider(loggerProvider);

const env = process.env;
const limits = JSON.parse(env['CUSTOMER_LIMITS'] ?? '{}') as Record<string, number>;

async function main(): Promise<void> {
  const app = await startApp({
    temporal: {
      address: env['TEMPORAL_ADDRESS'] ?? 'localhost:7233',
      namespace: env['TEMPORAL_NAMESPACE'] ?? 'default',
      taskQueue: env['TEMPORAL_TASK_QUEUE'] ?? 'installments',
    },
    kafka: {
      brokers: (env['KAFKA_BROKERS'] ?? 'localhost:9092').split(','),
      topic: env['KAFKA_TOPIC'] ?? 'bnpl.installments.events',
    },
    http: { port: Number(env['PORT'] ?? 8080) },
    limitOf: (customerId) => limits[customerId],
    clock: () => new Date(),
  });
  console.warn(`${SERVICE} listening on ${app.baseUrl}`);

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void app
        .stop()
        .then(() => Promise.all([tracerProvider.shutdown(), meterProvider.shutdown(), loggerProvider.shutdown()]))
        .finally(() => process.exit(0));
    });
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
