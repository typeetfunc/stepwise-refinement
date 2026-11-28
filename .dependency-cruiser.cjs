/** Architecture rules for source/ and tests/. Run: npm run arch */
module.exports = {
  forbidden: [
    {
      name: 'no-source-to-tests',
      comment: 'Production code must not depend on the test harness.',
      severity: 'error',
      from: { path: '^source/' },
      to: { path: '^tests/' },
    },
    {
      name: 'workflow-determinism',
      comment:
        'Temporal workflow code runs in a deterministic sandbox: only @temporalio/workflow and ' +
        'type-only imports of activities. No Node built-ins, no I/O libraries, no telemetry SDK.',
      severity: 'error',
      from: { path: '^source/.+/workflows?(\\.ts|/)' },
      to: {
        dependencyTypesNot: ['type-only'],
        pathNot: ['^node_modules/@temporalio/(workflow|common)/', '(^|/)workflows?(\\.ts|/)', '/domain/'],
      },
    },
    {
      name: 'domain-is-pure',
      comment: 'Domain logic (source/*/src/domain) has no I/O: no Temporal, Kafka, HTTP or Node built-ins.',
      severity: 'error',
      from: { path: '^source/[^/]+/src/domain/', pathNot: '\\.test\\.ts$' },
      to: { pathNot: ['^source/[^/]+/src/domain/'], dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    exclude: { path: '(^events/|^\\.stryker-tmp/)' },
  },
};
