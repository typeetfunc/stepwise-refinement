// Mutation testing, integration tier: api, activities, telemetry and app against the
// integration tests in tests/ (Temporal + Kafka). Threshold: .pipeline/config.yml (80 %).
// The pure domain (source/*/src/domain) has its own fast tier: stryker.unit.config.mjs.
// Workflow files are not mutated: they run in Temporal's sandbox, where Stryker cannot
// switch mutants. Keep business logic in domain/ and activities, which are mutated.
// Run through `npm run mutation:integration`: it starts Temporal and Redpanda once and sets
// MUTATION=1, which cuts property runs and quiet waits (tests/harness/budget.ts).
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  // related: false, because tests reach the code through the running system (dynamic import in
  // tests/<task>/system.ts), not through static imports Vitest could trace.
  // pool: forks, because Temporal's native runtime crashes in worker threads.
  vitest: { configFile: 'vitest.config.mts', related: false, pool: 'forks' },
  mutate: [
    'source/**/src/**/*.ts',
    '!source/**/src/domain/**',
    '!source/**/src/**/workflows.ts',
    '!source/**/src/**/*.test.ts',
    '!source/**/src/main.ts',
    '!source/**/src/otel.ts',
  ],
  coverageAnalysis: 'perTest',
  // Static mutants (module-level constants) need a full reload of the test environment
  // per mutant; the constants are names checked by the observability tests anyway.
  ignoreStatic: true,
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  thresholds: { high: 90, low: 80, break: 80 },
  concurrency: 4,
  timeoutMS: 10000,
};
