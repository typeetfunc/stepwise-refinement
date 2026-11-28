import { defineConfig } from 'vitest/config';

// Fast tier: unit and property tests next to the code (source/**/*.test.ts), no
// infrastructure. Used by `npm run test:unit` and the domain mutation run.
export default defineConfig({
  test: {
    include: ['source/**/*.test.ts'],
  },
});
