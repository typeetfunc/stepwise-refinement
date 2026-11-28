import type { TestProject } from 'vitest/node';
import { sharedInfraFromEnv, startInfra, type Infra } from './infra';
import { bundleWorkflows } from './workflows';
import './env';

// Starts the infrastructure once per test run, unless tests/harness/with-infra.ts already
// started it and passed it through TEST_TEMPORAL_ADDRESS / TEST_KAFKA_BROKERS (mutation
// testing reruns this setup many times, so it shares one Temporal and one Redpanda).
// Workers and the system under test are started inside each test file, so that
// mutation testing (Stryker) can switch mutants in the same process as the code.

let infra: Infra | undefined;

export async function setup(project: TestProject): Promise<void> {
  const [shared, bundles] = await Promise.all([
    sharedInfraFromEnv() ?? startInfra().then((started) => (infra = started)),
    bundleWorkflows(),
  ]);
  project.provide('workflowBundles', bundles);
  project.provide('temporalAddress', shared.temporalAddress);
  project.provide('temporalNamespace', shared.temporalNamespace);
  project.provide('kafkaBrokers', shared.kafkaBrokers);
}

export async function teardown(): Promise<void> {
  await infra?.stop();
}
