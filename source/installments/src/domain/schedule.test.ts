// Unit and property tests of the pure schedule rule (fast tier for mutation testing).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildSchedule } from './schedule';

const CREATED = new Date('2026-12-01T10:00:00Z');

describe('buildSchedule', () => {
  it('splits evenly and dates every 30 days', () => {
    expect(buildSchedule(30000, 3, CREATED)).toEqual([
      { number: 1, dueDate: '2026-12-31', amountMinor: 10000 },
      { number: 2, dueDate: '2027-01-30', amountMinor: 10000 },
      { number: 3, dueDate: '2027-03-01', amountMinor: 10000 },
    ]);
  });

  it('gives the remainder to the first installments', () => {
    expect(buildSchedule(10000, 3, CREATED).map((i) => i.amountMinor)).toEqual([3334, 3333, 3333]);
    expect(buildSchedule(1003, 4, CREATED).map((i) => i.amountMinor)).toEqual([251, 251, 251, 250]);
  });

  it('counts days from the UTC date of createdAt, not its time', () => {
    const lateEvening = new Date('2026-12-01T23:59:59Z');
    expect(buildSchedule(3000, 3, lateEvening)[0]!.dueDate).toBe('2026-12-31');
  });

  it('[INV-EX-1-01][INV-EX-1-02][INV-EX-1-03] properties hold for any amount, count and date', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 10_000_000 }),
        fc.constantFrom(3, 4, 6),
        fc.date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true }),
        (amount, count, createdAt) => {
          const schedule = buildSchedule(amount, count, createdAt);
          const amounts = schedule.map((i) => i.amountMinor);
          expect(amounts.reduce((a, b) => a + b, 0)).toBe(amount);
          expect(schedule.map((i) => i.number)).toEqual(Array.from({ length: count }, (_, k) => k + 1));
          expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
          for (let k = 1; k < count; k++) expect(amounts[k]).toBeLessThanOrEqual(amounts[k - 1]!);
          const day0 = Date.UTC(createdAt.getUTCFullYear(), createdAt.getUTCMonth(), createdAt.getUTCDate());
          schedule.forEach((inst, k) => {
            expect(Date.parse(`${inst.dueDate}T00:00:00Z`) - day0).toBe((k + 1) * 30 * 86_400_000);
          });
        },
      ),
    );
  });
});
