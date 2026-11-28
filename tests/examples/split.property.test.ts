// Harness self-test for property-based tests (fast-check). On failure fast-check prints
// the seed and path; replay with FC_SEED=<seed> (see fc.configureGlobal below).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

if (process.env.FC_SEED) fc.configureGlobal({ seed: Number(process.env.FC_SEED) });

function split(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, i) => base + (i < total % parts ? 1 : 0));
}

describe('harness: property-based', () => {
  it('[example][property] parts sum to the total and differ by at most 1', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 1, max: 24 }), (total, parts) => {
        const result = split(total, parts);
        expect(result.reduce((a, b) => a + b, 0)).toBe(total);
        expect(Math.max(...result) - Math.min(...result)).toBeLessThanOrEqual(1);
      }),
    );
  });
});
