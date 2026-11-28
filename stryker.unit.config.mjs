// Mutation testing, fast tier: the pure domain (source/*/src/domain) against the unit and
// property tests next to it (vitest.unit.config.mts). No infrastructure: milliseconds per mutant.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  vitest: { configFile: 'vitest.unit.config.mts' },
  mutate: ['source/**/src/domain/**/*.ts', '!source/**/src/domain/**/*.test.ts'],
  coverageAnalysis: 'perTest',
  incremental: true,
  incrementalFile: 'reports/stryker-unit-incremental.json',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation-unit/index.html' },
  jsonReporter: { fileName: 'reports/mutation-unit/mutation.json' },
  thresholds: { high: 90, low: 80, break: 80 },
};
