// InstallmentsService in one process: HTTP API + Temporal worker + Kafka producer.
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Client, Connection } from '@temporalio/client';
import { NativeConnection, Worker } from '@temporalio/worker';
import { Kafka, logLevel, Partitioners } from 'kafkajs';
import { createActivities } from './activities';
import { createApi } from './api';
import { LimitsLedger } from './domain/ledger';

export interface AppConfig {
  temporal: { address: string; namespace: string; taskQueue: string };
  kafka: { brokers: string[]; topic: string };
  http: { port: number };
  /** Credit limit of a customer in minor units; undefined means no limit (0). */
  limitOf: (customerId: string) => number | undefined;
  clock: () => Date;
  /** Prebuilt bundle of workflows.ts (tests build it once); without it the worker bundles at start. */
  workflowBundlePath?: string;
}

export interface RunningApp {
  baseUrl: string;
  stop(): Promise<void>;
}

/**
 * Starts producer, worker and HTTP server in that order. If a later part fails, the parts
 * already started are stopped in reverse order before the error is rethrown (R-source-005).
 */
export async function startApp(config: AppConfig): Promise<RunningApp> {
  const stops: Array<() => Promise<unknown>> = [];
  const stopAll = async () => {
    for (const stop of stops.reverse()) await stop().catch(() => undefined);
  };
  try {
    const kafka = new Kafka({
      clientId: 'installments-service',
      brokers: config.kafka.brokers,
      logLevel: logLevel.NOTHING,
    });
    const producer = kafka.producer({
      createPartitioner: Partitioners.DefaultPartitioner,
      allowAutoTopicCreation: false,
    });
    await producer.connect();
    stops.push(() => producer.disconnect());

    const workerConnection = await NativeConnection.connect({ address: config.temporal.address });
    stops.push(() => workerConnection.close());
    const worker = await Worker.create({
      connection: workerConnection,
      namespace: config.temporal.namespace,
      taskQueue: config.temporal.taskQueue,
      ...(config.workflowBundlePath
        ? { workflowBundle: { codePath: config.workflowBundlePath } }
        : { workflowsPath: join(__dirname, 'workflows.ts') }),
      activities: createActivities({ ledger: new LimitsLedger(config.limitOf), producer, topic: config.kafka.topic }),
    });
    const running = worker.run();
    stops.push(async () => {
      worker.shutdown();
      await running;
    });

    const connection = await Connection.connect({ address: config.temporal.address });
    stops.push(() => connection.close());
    const client = new Client({ connection, namespace: config.temporal.namespace });
    const server = createApi({ client, taskQueue: config.temporal.taskQueue, clock: config.clock });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject); // EADDRINUSE and friends
      server.listen(config.http.port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    stops.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const { port } = server.address() as AddressInfo;

    return { baseUrl: `http://127.0.0.1:${port}`, stop: stopAll };
  } catch (err) {
    await stopAll();
    throw err;
  }
}
