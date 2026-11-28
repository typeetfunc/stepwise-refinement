import { execFileSync } from 'node:child_process';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { RedpandaContainer, type StartedRedpandaContainer } from '@testcontainers/redpanda';

// Test infrastructure: a Temporal dev server (the `temporal` CLI on PATH, or TEMPORAL_CLI;
// otherwise the SDK downloads one) and a Kafka-compatible broker (Redpanda in Docker).

const REDPANDA_IMAGE = 'docker.redpanda.com/redpandadata/redpanda:v24.2.7';

export interface Infra {
  temporalAddress: string;
  temporalNamespace: string;
  kafkaBrokers: string[];
  stop(): Promise<void>;
}

function temporalCli(): string | undefined {
  if (process.env.TEMPORAL_CLI) return process.env.TEMPORAL_CLI;
  try {
    return execFileSync('which', ['temporal'], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** A Kafka-compatible broker; also used alone by tests that need their own (outage tests). */
export async function startRedpanda(): Promise<StartedRedpandaContainer> {
  const redpanda = await new RedpandaContainer(REDPANDA_IMAGE).start();
  // Redpanda refuses writes when the disk has less than storage_min_free_bytes free
  // (default 5 GiB), which a busy Docker VM often has. Tests write a few KB.
  const relaxed = await redpanda.exec([
    'rpk',
    'cluster',
    'config',
    'set',
    'storage_min_free_bytes',
    String(256 * 1024 * 1024),
  ]);
  if (relaxed.exitCode !== 0) throw new Error(`rpk cluster config set failed: ${relaxed.output}`);
  return redpanda;
}

export async function startInfra(): Promise<Infra> {
  const cli = temporalCli();
  const [temporal, redpanda] = await Promise.all([
    TestWorkflowEnvironment.createLocal({
      server: {
        executable: cli ? { type: 'existing-path', path: cli } : { type: 'cached-download' },
        extraArgs: ['--log-level', 'error'],
      },
    }),
    startRedpanda(),
  ]);
  return {
    temporalAddress: temporal.address,
    temporalNamespace: temporal.namespace ?? 'default',
    kafkaBrokers: [redpanda.getBootstrapServers()],
    async stop() {
      await Promise.allSettled([temporal.teardown(), redpanda.stop()]);
    },
  };
}

/** Infrastructure started by tests/harness/with-infra.ts and shared through the environment. */
export function sharedInfraFromEnv(): Omit<Infra, 'stop'> | undefined {
  const { TEST_TEMPORAL_ADDRESS, TEST_TEMPORAL_NAMESPACE, TEST_KAFKA_BROKERS } = process.env;
  if (!TEST_TEMPORAL_ADDRESS || !TEST_KAFKA_BROKERS) return undefined;
  return {
    temporalAddress: TEST_TEMPORAL_ADDRESS,
    temporalNamespace: TEST_TEMPORAL_NAMESPACE ?? 'default',
    kafkaBrokers: TEST_KAFKA_BROKERS.split(','),
  };
}
