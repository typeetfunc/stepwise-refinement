// Unit and model-based tests of the limits ledger (fast tier for mutation testing).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LimitsLedger } from './ledger';

describe('LimitsLedger', () => {
  it('reserves while reserved + amount <= limit, including the exact limit', () => {
    const ledger = new LimitsLedger(() => 50000);
    expect(ledger.reserve('p1', 'c', 20000)).toBe('reserved');
    expect(ledger.reserve('p2', 'c', 30001)).toBe('rejected');
    expect(ledger.reserve('p3', 'c', 30000)).toBe('reserved');
    expect(ledger.reservedFor('c')).toBe(50000);
    expect(ledger.reserve('p4', 'c', 1)).toBe('rejected');
  });

  it('treats a customer without a limit as limit 0', () => {
    const ledger = new LimitsLedger(() => undefined);
    expect(ledger.limit('c')).toBe(0);
    expect(ledger.reserve('p1', 'c', 1000)).toBe('rejected');
    expect(ledger.reservedFor('c')).toBe(0);
  });

  it('is idempotent by planId and keeps customers apart', () => {
    const ledger = new LimitsLedger((id) => ({ a: 10000, b: 5000 })[id]);
    expect(ledger.reserve('p1', 'a', 6000)).toBe('reserved');
    expect(ledger.reserve('p1', 'a', 6000)).toBe('reserved');
    expect(ledger.reservedFor('a')).toBe(6000);
    expect(ledger.reserve('p2', 'b', 6000)).toBe('rejected');
    expect(ledger.reserve('p2', 'b', 1000)).toBe('rejected'); // first outcome wins
    expect(ledger.reservedFor('b')).toBe(0);
  });

  it('[INV-EX-1-04] reserved never exceeds the limit for any sequence, retries included', () => {
    const request = fc.record({
      plan: fc.integer({ min: 0, max: 15 }),
      customer: fc.constantFrom('a', 'b', 'none'),
      amount: fc.integer({ min: 1, max: 40000 }),
    });
    fc.assert(
      fc.property(fc.array(request, { maxLength: 40 }), (requests) => {
        const limits: Record<string, number> = { a: 50000, b: 120000 };
        const ledger = new LimitsLedger((id) => limits[id]);
        const model = new Map<string, boolean>();
        const reserved: Record<string, number> = {};
        for (const r of requests) {
          const planId = `${r.customer}-${r.plan}`;
          const outcome = ledger.reserve(planId, r.customer, r.amount);
          if (!model.has(planId)) {
            const fits = (reserved[r.customer] ?? 0) + r.amount <= (limits[r.customer] ?? 0);
            model.set(planId, fits);
            if (fits) reserved[r.customer] = (reserved[r.customer] ?? 0) + r.amount;
          }
          expect(outcome).toBe(model.get(planId) ? 'reserved' : 'rejected');
          expect(ledger.reservedFor(r.customer)).toBe(reserved[r.customer] ?? 0);
          expect(ledger.reservedFor(r.customer)).toBeLessThanOrEqual(limits[r.customer] ?? 0);
        }
      }),
    );
  });
});
