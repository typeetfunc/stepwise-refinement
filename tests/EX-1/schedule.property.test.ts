// EX-1 property-based tests for the schedule invariants, end to end through the API and
// the published event (black-box). Replay a failure with FC_SEED=<seed>.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runs } from '../harness/budget';
import { InstallmentsSystem, NOW, planBody } from './system';

if (process.env.FC_SEED) fc.configureGlobal({ seed: Number(process.env.FC_SEED) });

const DAY_MS = 86_400_000;
const system = new InstallmentsSystem(() => 1_000_000_000_000); // the limit never matters here
beforeAll(() => system.start());
afterAll(() => system.stop());

interface Installment {
  number: number;
  dueDate: string;
  amountMinor: number;
}

const validAmount = fc.integer({ min: 1000, max: 10_000_000 });
const validCount = fc.constantFrom(3, 4, 6);

async function scheduleFor(amountMinor: number, installmentsCount: number): Promise<Installment[]> {
  const body = planBody({ customerId: 'prop', amountMinor, installmentsCount });
  expect((await system.createPlan(body)).status).toBe(202);
  const event = await system.outcomeEvent(body.planId); // validated against the catalog schema
  expect(event.name).toBe('InstallmentPlanCreated');
  return (event.value as { installments: Installment[] }).installments;
}

describe('EX-1 schedule invariants', () => {
  it('[INV-EX-1-01][INV-EX-1-02][INV-EX-1-03] any valid plan: amounts add up, differ by at most 1 and never increase, due every 30 days', async () => {
    await fc.assert(
      fc.asyncProperty(validAmount, validCount, async (amountMinor, count) => {
        const installments = await scheduleFor(amountMinor, count);
        const amounts = installments.map((i) => i.amountMinor);

        // INV-EX-1-01
        expect(amounts.reduce((a, b) => a + b, 0)).toBe(amountMinor);
        // INV-EX-1-02
        expect(installments).toHaveLength(count);
        expect(installments.map((i) => i.number)).toEqual(Array.from({ length: count }, (_, k) => k + 1));
        expect(Math.min(...amounts)).toBeGreaterThanOrEqual(1);
        expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
        for (let k = 1; k < amounts.length; k++) expect(amounts[k]).toBeLessThanOrEqual(amounts[k - 1]!);
        expect(amounts[0]).toBe(Math.floor(amountMinor / count) + (amountMinor % count === 0 ? 0 : 1));
        // INV-EX-1-03
        installments.forEach((inst, k) => {
          expect(inst.dueDate).toBe(new Date(NOW.getTime() + (k + 1) * 30 * DAY_MS).toISOString().slice(0, 10));
        });
      }),
      { numRuns: runs(25) },
    );
  });

  it('[INV-EX-1-02] metamorphic: a multiple of the count splits into equal installments', async () => {
    await fc.assert(
      fc.asyncProperty(validCount, fc.integer({ min: 334, max: 1_666_666 }), async (count, per) => {
        fc.pre(per * count >= 1000 && per * count <= 10_000_000);
        const installments = await scheduleFor(per * count, count);
        expect(installments.map((i) => i.amountMinor)).toEqual(Array(count).fill(per));
      }),
      { numRuns: runs(10) },
    );
  });

  it('[INV-EX-1-02] any installmentsCount outside {3, 4, 6} and any amount outside 1000..10000000 is refused', async () => {
    const badCount = fc.integer({ min: -10, max: 30 }).filter((n) => ![3, 4, 6].includes(n));
    const badAmount = fc.oneof(
      fc.integer({ min: -1_000_000, max: 999 }),
      fc.integer({ min: 10_000_001, max: 2 ** 40 }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          badCount.map((installmentsCount) => planBody({ customerId: 'prop', installmentsCount })),
          badAmount.map((amountMinor) => planBody({ customerId: 'prop', amountMinor })),
        ),
        async (body) => {
          const res = await system.createPlan(body);
          expect(res.status).toBe(400);
          expect(res.body['error']).toBe('VALIDATION_FAILED');
          expect((await system.getPlan(body.planId)).status).toBe(404);
        },
      ),
      { numRuns: runs(30) },
    );
  });
});
