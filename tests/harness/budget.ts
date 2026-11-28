// Test budget. `npm run mutation` sets MUTATION=1: every mutant reruns the tests, so
// property / model-based runs and "nothing more arrives" waits are cut down there.
// Normal runs keep the full budget.
export const MUTATION = process.env.MUTATION === '1';

/** fast-check numRuns: the full count normally, a fifth (at least 3) under mutation testing. */
export function runs(full: number): number {
  return MUTATION ? Math.max(3, Math.ceil(full / 5)) : full;
}

/** How long to wait to prove that no further message arrives. */
export function quietMs(full: number): number {
  return MUTATION ? Math.min(full, 150) : full;
}
