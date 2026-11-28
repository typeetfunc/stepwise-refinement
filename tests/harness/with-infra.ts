// Runs a command with the test infrastructure started once and shared through the
// environment: npx tsx tests/harness/with-infra.ts -- <command> [args...]
// Used by `npm run mutation`, where Stryker reruns the Vitest global setup per test runner.
import { spawn } from 'node:child_process';
import { startInfra } from './infra';

const args = process.argv.slice(2).filter((a, i) => !(i === 0 && a === '--'));
if (args.length === 0) {
  console.error('usage: tsx tests/harness/with-infra.ts -- <command> [args...]');
  process.exit(2);
}

async function main(): Promise<number> {
  const infra = await startInfra();
  const child = spawn(args[0]!, args.slice(1), {
    stdio: 'inherit',
    env: {
      ...process.env,
      TEST_TEMPORAL_ADDRESS: infra.temporalAddress,
      TEST_TEMPORAL_NAMESPACE: infra.temporalNamespace,
      TEST_KAFKA_BROKERS: infra.kafkaBrokers.join(','),
    },
  });
  const code = await new Promise<number>((resolve) => child.on('exit', (c) => resolve(c ?? 1)));
  await infra.stop();
  return code;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  },
);
