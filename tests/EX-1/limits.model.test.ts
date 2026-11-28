// EX-1 model-based test for the plan lifecycle and the limit ledger: random sequences of
// new, duplicate, conflicting and invalid requests against an in-test model.
// Replay a failure with FC_SEED=<seed>.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { quietMs, runs } from '../harness/budget';
import { InstallmentsSystem, planBody, withSchema, type CreateInstallmentPlanBody } from './system';

if (process.env.FC_SEED) fc.configureGlobal({ seed: Number(process.env.FC_SEED) });

// Customer ids are "<run>:<profile>"; the profile decides the limit.
const PROFILE_LIMITS: Record<string, number> = { a: 50000, b: 120000, none: 0 };
const system = new InstallmentsSystem((id) => {
  const profile = id.split(':')[1] ?? '';
  return profile === 'none' ? undefined : PROFILE_LIMITS[profile];
});
beforeAll(() => system.start());
afterAll(() => system.stop());

type Status = 'ACTIVE' | 'REJECTED';
interface PlanModel {
  body: CreateInstallmentPlanBody;
  status: Status;
}
interface Model {
  run: string;
  reserved: Record<string, number>;
  plans: PlanModel[];
}
type Real = InstallmentsSystem;

const customerOf = (run: string, profile: string) => `${run}:${profile}`;
const limitOf = (customerId: string) => PROFILE_LIMITS[customerId.split(':')[1] ?? ''] ?? 0;

class CreatePlan implements fc.AsyncCommand<Model, Real> {
  constructor(
    readonly profile: string,
    readonly amountMinor: number,
    readonly count: number,
  ) {}
  check = () => true;
  async run(m: Model, real: Real): Promise<void> {
    const customerId = customerOf(m.run, this.profile);
    const body = planBody({ customerId, amountMinor: this.amountMinor, installmentsCount: this.count });
    const res = await real.createPlan(body);
    expect(res).toEqual({ status: 202, body: { planId: body.planId, status: 'PENDING' } });

    const event = await real.outcomeEvent(body.planId);
    const reserved = m.reserved[customerId] ?? 0;
    const fits = reserved + this.amountMinor <= limitOf(customerId); // guard from the RFC
    expect(event.name).toBe(fits ? 'InstallmentPlanCreated' : 'InstallmentPlanRejected');
    if (fits) m.reserved[customerId] = reserved + this.amountMinor;
    m.plans.push({ body, status: fits ? 'ACTIVE' : 'REJECTED' });
    // INV-EX-1-04: the model never reserves above the limit, and the system agreed with it.
    expect(m.reserved[customerId] ?? 0).toBeLessThanOrEqual(limitOf(customerId));
  }
  toString = () => `create(${this.profile}, ${this.amountMinor}, ${this.count})`;
}

class RepeatPlan implements fc.AsyncCommand<Model, Real> {
  constructor(readonly pick: number) {}
  check = (m: Readonly<Model>) => m.plans.length > 0;
  async run(m: Model, real: Real): Promise<void> {
    const plan = m.plans[this.pick % m.plans.length]!;
    await real.waitForStatus(plan.body.planId, plan.status);
    const res = await real.createPlan(plan.body);
    expect(res).toEqual({ status: 202, body: { planId: plan.body.planId, status: plan.status } });
  }
  toString = () => `repeat(#${this.pick})`;
}

class ConflictPlan implements fc.AsyncCommand<Model, Real> {
  constructor(readonly pick: number) {}
  check = (m: Readonly<Model>) => m.plans.length > 0;
  async run(m: Model, real: Real): Promise<void> {
    const plan = m.plans[this.pick % m.plans.length]!;
    const res = await real.createPlan({ ...plan.body, orderId: `${plan.body.orderId}-other` });
    expect(res).toEqual({ status: 409, body: { error: 'PLAN_ID_CONFLICT' } });
  }
  toString = () => `conflict(#${this.pick})`;
}

class InvalidPlan implements fc.AsyncCommand<Model, Real> {
  constructor(readonly profile: string) {}
  check = () => true;
  async run(m: Model, real: Real): Promise<void> {
    const body = planBody({ customerId: customerOf(m.run, this.profile), installmentsCount: 5 });
    expect((await real.createPlan(body)).status).toBe(400);
    expect((await real.getPlan(body.planId)).status).toBe(404);
  }
  toString = () => `invalid(${this.profile})`;
}

const profile = fc.constantFrom('a', 'b', 'none');
const commands = fc.commands(
  [
    fc
      .tuple(profile, fc.integer({ min: 1000, max: 60000 }), fc.constantFrom(3, 4, 6))
      .map(([p, a, c]) => new CreatePlan(p, a, c)),
    fc.nat().map((n) => new RepeatPlan(n)),
    fc.nat().map((n) => new ConflictPlan(n)),
    profile.map((p) => new InvalidPlan(p)),
  ],
  { maxCommands: 8 },
);

describe('EX-1 plan lifecycle and limits (model-based)', () => {
  it('[INV-EX-1-04][INV-EX-1-05] for any request sequence: reserved <= limit, exactly one schema-valid outcome per plan', async () => {
    await fc.assert(
      fc.asyncProperty(commands, async (cmds) => {
        const model: Model = { run: crypto.randomUUID(), reserved: {}, plans: [] };
        await fc.asyncModelRun(() => ({ model, real: system }), cmds);

        // INV-EX-1-05: after the sequence, every plan has exactly one outcome event, of the
        // type the model expects, valid against the catalog schema; duplicates added nothing.
        for (const plan of model.plans) {
          const events = await system.events.settled(plan.body.planId, 0);
          expect(events, plan.body.planId).toHaveLength(1);
          const event = withSchema(events[0]!);
          expect(event.name).toBe(plan.status === 'ACTIVE' ? 'InstallmentPlanCreated' : 'InstallmentPlanRejected');
        }
        await new Promise((r) => setTimeout(r, quietMs(300))); // late duplicates would arrive now
        for (const plan of model.plans)
          expect(system.events.messages.filter((m) => m.key === plan.body.planId)).toHaveLength(1);

        // INV-EX-1-04: what the system created per customer never exceeds the limit.
        const createdPerCustomer: Record<string, number> = {};
        for (const plan of model.plans.filter((p) => p.status === 'ACTIVE')) {
          createdPerCustomer[plan.body.customerId] =
            (createdPerCustomer[plan.body.customerId] ?? 0) + plan.body.amountMinor;
        }
        for (const [customerId, total] of Object.entries(createdPerCustomer)) {
          expect(total).toBeLessThanOrEqual(limitOf(customerId));
        }
      }),
      { numRuns: runs(6) },
    );
  });
});
