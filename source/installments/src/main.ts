// Process entry point: OpenTelemetry SDK (otel.ts) and InstallmentsService (app.ts).
// Run: npm start (see source/README.md for the environment).
import { startApp } from './app';
import { startTelemetry } from './otel';
import { SERVICE } from './telemetry';

async function main(): Promise<void> {
  const telemetry = startTelemetry(SERVICE);
  const env = process.env;
  const limits = JSON.parse(env['CUSTOMER_LIMITS'] ?? '{}') as Record<string, number>;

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
      // Flush telemetry whatever happens, and report a failed stop (R-source-005).
      void app
        .stop()
        .then(
          () => 0,
          (err: unknown) => {
            console.error(err);
            return 1;
          },
        )
        .then(async (code) => {
          await telemetry.shutdown().catch((err: unknown) => console.error(err));
          process.exit(code);
        });
    });
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
