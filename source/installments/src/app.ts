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

export async function startApp(config: AppConfig): Promise<RunningApp> {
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

  const workerConnection = await NativeConnection.connect({ address: config.temporal.address });
  const worker = await Worker.create({
    connection: workerConnection,
    namespace: config.temporal.namespace,
    taskQueue: config.temporal.taskQueue,
    ...(config.workflowBundlePath
      ? { workflowBundle: { codePath: config.workflowBundlePath } }
      : { workflowsPath: join(__dirname, 'workflows.ts') }),
    activities: createActivities({
      ledger: new LimitsLedger(config.limitOf),
      producer,
      topic: config.kafka.topic,
      clock: config.clock,
    }),
  });
  const running = worker.run();

  const connection = await Connection.connect({ address: config.temporal.address });
  const client = new Client({ connection, namespace: config.temporal.namespace });
  const server = createApi({ client, taskQueue: config.temporal.taskQueue });
  await new Promise<void>((resolve) => server.listen(config.http.port, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    async stop() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      worker.shutdown();
      await running;
      await Promise.allSettled([connection.close(), workerConnection.close(), producer.disconnect()]);
    },
  };
}
