// Harness self-test: Temporal dev server + worker, Kafka topic, catalog schema validation.
// Not tied to an RFC; proves the setup from /pipeline-init works.
import { join } from 'node:path';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { kafkaClient, TopicRecorder } from '../harness/kafka';
import { assertMatchesSchema } from '../harness/schemas';
import { temporalClient, uniqueTaskQueue, workerConnection } from '../harness/temporal';
import { pingActivities } from './fixtures/ping-activities';

const TOPIC = 'example.pings';
const FIXTURE_CATALOG = join(__dirname, 'fixtures/catalog');

describe('harness: Temporal + Kafka + catalog schemas', () => {
  const taskQueue = uniqueTaskQueue('example');
  const recorder = new TopicRecorder([TOPIC]);
  const producer = kafkaClient('example-producer').producer();
  let worker: Worker;
  let run: Promise<void>;
  let temporal: Awaited<ReturnType<typeof temporalClient>>;

  beforeAll(async () => {
    await recorder.start();
    await producer.connect();
    worker = await Worker.create({
      connection: await workerConnection(),
      taskQueue,
      workflowsPath: join(__dirname, 'fixtures/ping-workflow.ts'),
      activities: pingActivities(producer, TOPIC),
    });
    run = worker.run();
    temporal = await temporalClient();
  });

  afterAll(async () => {
    worker?.shutdown();
    await run;
    await Promise.allSettled([producer.disconnect(), recorder.stop(), temporal?.close()]);
  });

  it('[example][bb] runs a workflow whose activity publishes a schema-valid message', async () => {
    const pingId = crypto.randomUUID();
    const result = await temporal.client.workflow.execute('pingWorkflow', {
      taskQueue,
      workflowId: `ping-${pingId}`,
      args: [pingId, 21],
    });
    expect(result).toBe(42);
    const [message] = await recorder.waitFor(pingId);
    expect(message!.value).toEqual({ pingId, count: 21 });
    assertMatchesSchema('ExamplePinged', '0.0.1', message!.value, FIXTURE_CATALOG);
  });

  it('[example][bb] schema validation rejects a payload that breaks the contract', () => {
    expect(() => assertMatchesSchema('ExamplePinged', '0.0.1', { pingId: 'x', count: 0 }, FIXTURE_CATALOG)).toThrow(
      /schema violation/,
    );
  });
});
