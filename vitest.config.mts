import { defineConfig } from 'vitest/config';

// One Vitest run for every test kind. Test names carry the ids from the RFC:
// [UC-<task>-NN.M][bb], [UC-<task>-NN.M][obs], [INV-<task>-NN]. See tests/README.md.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'source/**/*.test.ts'],
    globalSetup: ['tests/harness/global-setup.ts'],
    setupFiles: ['tests/harness/setup-telemetry.ts'],
    // Temporal's native runtime is per process: run test files in forked processes.
    pool: 'forks',
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // fast-check seeds are printed on failure; FC_SEED=<n> replays a run.
    reporters: ['default'],
  },
});
