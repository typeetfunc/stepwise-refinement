import { execFileSync } from 'node:child_process';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { RedpandaContainer, type StartedRedpandaContainer } from '@testcontainers/redpanda';
import type { TestProject } from 'vitest/node';
import './env';

// Starts the infrastructure once per test run:
// - a Temporal dev server (the `temporal` CLI on PATH, or TEMPORAL_CLI; otherwise the SDK downloads one);
// - a Kafka-compatible broker (Redpanda in Docker, via Testcontainers).
// Workers and the system under test are started inside each test file, so that
// mutation testing (Stryker) can switch mutants in the same process as the code.

const REDPANDA_IMAGE = 'docker.redpanda.com/redpandadata/redpanda:v24.2.7';

function temporalCli(): string | undefined {
  if (process.env.TEMPORAL_CLI) return process.env.TEMPORAL_CLI;
  try {
    return execFileSync('which', ['temporal'], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return undefined;
  }
}

let temporal: TestWorkflowEnvironment | undefined;
let redpanda: StartedRedpandaContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  const cli = temporalCli();
  [temporal, redpanda] = await Promise.all([
    TestWorkflowEnvironment.createLocal({
      server: {
        executable: cli ? { type: 'existing-path', path: cli } : { type: 'cached-download' },
        extraArgs: ['--log-level', 'error'],
      },
    }),
    new RedpandaContainer(REDPANDA_IMAGE).start(),
  ]);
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
  project.provide('temporalAddress', temporal.address);
  project.provide('temporalNamespace', temporal.namespace ?? 'default');
  project.provide('kafkaBrokers', [redpanda.getBootstrapServers()]);
}

export async function teardown(): Promise<void> {
  await Promise.allSettled([temporal?.teardown(), redpanda?.stop()]);
}
