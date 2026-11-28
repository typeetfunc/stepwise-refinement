import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// Rules from code review (docs/review-rules.md). Each message starts with the rule id.
const SOURCE_SYNTAX = [
  {
    // R-obs-001
    selector: "Property[key.value='url.path'] MemberExpression[property.name='url']",
    message:
      'R-obs-001: url.path must be the parsed pathname, not req.url (query strings leak client input into traces).',
  },
];
const ACTIVITY_SYNTAX = [
  // R-source-001: a retried activity must publish exactly the same payload.
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message:
      'R-source-001: no clock in activities; take time from the workflow arguments so retries publish the same payload.',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message:
      'R-source-001: no clock in activities; take time from the workflow arguments so retries publish the same payload.',
  },
  {
    selector: 'CallExpression[callee.property.name=/^(clock|now|randomUUID|random)$/]',
    message:
      'R-source-001: no clock or random ids in activities; pass them from the workflow so retries publish the same payload.',
  },
];

export default tseslint.config(
  { ignores: ['**/node_modules/**', 'events/**', 'reports/**', '.stryker-tmp/**', 'scripts/forgejo/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.mts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['source/**/*.ts'],
    ignores: ['source/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...SOURCE_SYNTAX],
      'no-restricted-globals': [
        'error',
        {
          name: 'decodeURIComponent',
          message:
            'R-source-002: decodeURIComponent throws on bad input; use decodePathSegment() inside the request handler.',
        },
      ],
    },
  },
  {
    files: ['source/**/activities.ts'],
    rules: { 'no-restricted-syntax': ['error', ...SOURCE_SYNTAX, ...ACTIVITY_SYNTAX] },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { module: 'writable', require: 'readonly' } },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly' } },
  },
);
