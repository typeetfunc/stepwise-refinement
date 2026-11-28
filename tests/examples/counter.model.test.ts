// Harness self-test for model-based tests (fast-check commands): a bounded counter
// against a trivial model.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

class BoundedCounter {
  value = 0;
  constructor(readonly max: number) {}
  increment(): boolean {
    if (this.value >= this.max) return false;
    this.value += 1;
    return true;
  }
  reset(): void {
    this.value = 0;
  }
}

interface Model {
  value: number;
  max: number;
}

class Increment implements fc.Command<Model, BoundedCounter> {
  check = () => true;
  run(model: Model, real: BoundedCounter): void {
    const accepted = real.increment();
    expect(accepted).toBe(model.value < model.max);
    if (accepted) model.value += 1;
    expect(real.value).toBe(model.value);
    expect(real.value).toBeLessThanOrEqual(model.max);
  }
  toString = () => 'increment';
}

class Reset implements fc.Command<Model, BoundedCounter> {
  check = () => true;
  run(model: Model, real: BoundedCounter): void {
    real.reset();
    model.value = 0;
    expect(real.value).toBe(0);
  }
  toString = () => 'reset';
}

describe('harness: model-based', () => {
  it('[example][model] counter agrees with the model for any command sequence', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5 }),
        fc.commands([fc.constant(new Increment()), fc.constant(new Reset())]),
        (max, cmds) => {
          fc.modelRun(() => ({ model: { value: 0, max }, real: new BoundedCounter(max) }), cmds);
        },
      ),
    );
  });
});
