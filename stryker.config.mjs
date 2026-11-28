// Mutation testing for changed production code. Threshold: .pipeline/config.yml (80 %).
// Workflow files are not mutated: they run in Temporal's sandbox, where Stryker cannot
// switch mutants. Keep business logic in domain/ and activities, which are mutated.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.config.mts' },
  plugins: ['@stryker-mutator/vitest-runner'],
  mutate: [
    'source/**/src/**/*.ts',
    '!source/**/src/**/workflows.ts',
    '!source/**/src/**/*.test.ts',
    '!source/**/src/main.ts',
  ],
  coverageAnalysis: 'perTest',
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  thresholds: { high: 90, low: 80, break: 80 },
  concurrency: 2,
  timeoutMS: 30000,
};
