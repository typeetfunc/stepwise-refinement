// EX-1 black-box tests: one per RFC scenario, through the HTTP API and the Kafka channel.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dueDate, InstallmentsSystem, NOW, planBody, TOPIC } from './system';

const LIMITS: Record<string, number> = {
  'c-1': 100000,
  'c-2': 100000,
  'c-3': 20000,
  'c-4': 50000,
  'c-5': 50000,
  'c-7': 100000,
  'c-8': 100000,
};

const system = new InstallmentsSystem((id) => LIMITS[id]);
beforeAll(() => system.start());
afterAll(() => system.stop());

describe('UC-EX-1-01: Create an installment plan', () => {
  // Given customer "c-1" has a limit of 100000 and nothing reserved
  // When the checkout sends CreateInstallmentPlan planId "P1", customer "c-1", order "o-1", amountMinor 30000, installmentsCount 3
  // Then the response is 202 with status "PENDING"
  // And InstallmentPlanCreated is published on "bnpl.installments.events" with key "P1" and the schedule
  // And GET /installment-plans/P1 returns status "ACTIVE" with the same installments
  it('[UC-EX-1-01.1][bb] plan within the limit is created with an even schedule', async () => {
    const body = planBody({ customerId: 'c-1', orderId: 'o-1', amountMinor: 30000, installmentsCount: 3 });

    const res = await system.createPlan(body);

    expect(res).toEqual({ status: 202, body: { planId: body.planId, status: 'PENDING' } });
    const event = await system.outcomeEvent(body.planId);
    const installments = [
      { number: 1, dueDate: '2026-12-31', amountMinor: 10000 },
      { number: 2, dueDate: '2027-01-30', amountMinor: 10000 },
      { number: 3, dueDate: '2027-03-01', amountMinor: 10000 },
    ];
    expect(event.topic).toBe(TOPIC);
    expect(event.name).toBe('InstallmentPlanCreated');
    expect(event.value).toEqual({
      planId: body.planId,
      customerId: 'c-1',
      orderId: 'o-1',
      amountMinor: 30000,
      currency: 'EUR',
      installments,
      createdAt: NOW.toISOString(),
    });
    const plan = await system.waitForStatus(body.planId, 'ACTIVE');
    expect(plan).toEqual({ status: 200, body: { ...body, status: 'ACTIVE', installments } });
    expect(await system.events.settled(body.planId, 300)).toHaveLength(1);
  });

  // Given customer "c-2" has a limit of 100000
  // When the checkout creates plan "P2" for amountMinor 10000 with installmentsCount 3
  // Then InstallmentPlanCreated for "P2" has installment amounts 3334, 3333, 3333
  it('[UC-EX-1-01.2][bb] remainder goes to the first installments', async () => {
    const body = planBody({ customerId: 'c-2', amountMinor: 10000, installmentsCount: 3 });

    expect((await system.createPlan(body)).status).toBe(202);

    const event = await system.outcomeEvent(body.planId);
    expect(event.name).toBe('InstallmentPlanCreated');
    expect((event.value as { installments: unknown }).installments).toEqual([
      { number: 1, dueDate: dueDate(1), amountMinor: 3334 },
      { number: 2, dueDate: dueDate(2), amountMinor: 3333 },
      { number: 3, dueDate: dueDate(3), amountMinor: 3333 },
    ]);
  });

  // Given customer "c-3" has a limit of 20000
  // When the checkout creates plan "P3" for amountMinor 30000 with installmentsCount 3
  // Then the response is 202 with status "PENDING"
  // And InstallmentPlanRejected is published with key "P3" and reason "LIMIT_EXCEEDED"
  // And no InstallmentPlanCreated is published for "P3"
  // And GET /installment-plans/P3 returns status "REJECTED" with reason "LIMIT_EXCEEDED"
  it('[UC-EX-1-01.3][bb] amount above the limit is rejected', async () => {
    const body = planBody({ customerId: 'c-3', orderId: 'o-3', amountMinor: 30000 });

    const res = await system.createPlan(body);

    expect(res).toEqual({ status: 202, body: { planId: body.planId, status: 'PENDING' } });
    const event = await system.outcomeEvent(body.planId);
    expect(event.name).toBe('InstallmentPlanRejected');
    expect(event.value).toEqual({
      planId: body.planId,
      customerId: 'c-3',
      orderId: 'o-3',
      amountMinor: 30000,
      currency: 'EUR',
      reason: 'LIMIT_EXCEEDED',
      rejectedAt: NOW.toISOString(),
    });
    expect(await system.events.settled(body.planId, 500)).toHaveLength(1);
    const plan = await system.waitForStatus(body.planId, 'REJECTED');
    expect(plan).toEqual({ status: 200, body: { ...body, status: 'REJECTED', reason: 'LIMIT_EXCEEDED' } });
  });

  // Given customer "c-4" has a limit of 50000
  // And plan "P4a" for amountMinor 30000 was created for "c-4"
  // When the checkout creates plan "P4b" for amountMinor 30000 for "c-4"
  // Then InstallmentPlanRejected is published for "P4b" with reason "LIMIT_EXCEEDED"
  it('[UC-EX-1-01.4][bb] limit used by an earlier plan is not available to the next one', async () => {
    const first = planBody({ customerId: 'c-4', amountMinor: 30000 });
    await system.createPlan(first);
    expect((await system.outcomeEvent(first.planId)).name).toBe('InstallmentPlanCreated');

    const second = planBody({ customerId: 'c-4', amountMinor: 30000 });
    expect((await system.createPlan(second)).status).toBe(202);

    const event = await system.outcomeEvent(second.planId);
    expect(event.name).toBe('InstallmentPlanRejected');
    expect((event.value as { reason: string }).reason).toBe('LIMIT_EXCEEDED');
  });

  // Given customer "c-5" has a limit of 50000
  // And plan "P5a" for amountMinor 20000 was created for "c-5"
  // When the checkout creates plan "P5b" for amountMinor 30000 with installmentsCount 6
  // Then InstallmentPlanCreated is published for "P5b" with six installments of 5000
  it('[UC-EX-1-01.5][bb] amount exactly equal to the available limit is accepted', async () => {
    const first = planBody({ customerId: 'c-5', amountMinor: 20000 });
    await system.createPlan(first);
    expect((await system.outcomeEvent(first.planId)).name).toBe('InstallmentPlanCreated');

    const second = planBody({ customerId: 'c-5', amountMinor: 30000, installmentsCount: 6 });
    await system.createPlan(second);

    const event = await system.outcomeEvent(second.planId);
    expect(event.name).toBe('InstallmentPlanCreated');
    expect((event.value as { installments: unknown }).installments).toEqual(
      [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, dueDate: dueDate(n), amountMinor: 5000 })),
    );
  });

  // When the checkout sends CreateInstallmentPlan with <field> = <value>
  // Then the response is 400 with error "VALIDATION_FAILED" naming <field>
  // And no workflow is started and no event is published for that planId
  it.each([
    { field: 'installmentsCount', value: 5 },
    { field: 'amountMinor', value: 999 },
    { field: 'amountMinor', value: 10000001 },
    { field: 'currency', value: 'USD' },
    { field: 'planId', value: 'not-a-uuid' },
    { field: 'customerId', value: '' },
  ])(
    '[UC-EX-1-01.6][bb] invalid request is refused without starting a plan: $field = $value',
    async ({ field, value }) => {
      const body = { ...planBody({ customerId: 'c-1' }), [field]: value };

      const res = await system.createPlan(body);

      expect(res.status).toBe(400);
      expect(res.body['error']).toBe('VALIDATION_FAILED');
      expect(JSON.stringify(res.body['details'])).toContain(field);
      expect((await system.getPlan(String(body.planId))).status).toBe(404);
      expect(await system.events.settled(String(body.planId), 300)).toHaveLength(0);
    },
  );

  it.each([
    { name: 'body is not JSON', raw: '{"planId":' },
    { name: 'body is a JSON array', raw: '[]' },
    { name: 'body is JSON null', raw: 'null' },
  ])('[UC-EX-1-01.6][bb] invalid request is refused: $name', async ({ raw }) => {
    const res = await system.postRaw(raw);
    expect(res.status).toBe(400);
    expect(res.body['error']).toBe('VALIDATION_FAILED');
  });

  it.each([
    { field: 'orderId', body: { orderId: '' } },
    { field: 'orderId', body: { orderId: 'o'.repeat(65) } },
    { field: 'customerId', body: { customerId: 'c'.repeat(65) } },
    { field: 'amountMinor', body: { amountMinor: 1500.5 } },
    { field: 'promoCode', body: { promoCode: 'X' } },
  ])('[UC-EX-1-01.6][bb] invalid request is refused: $field in $body', async ({ field, body: overrides }) => {
    const body = { ...planBody({ customerId: 'c-1' }), ...overrides };
    const res = await system.createPlan(body);
    expect(res.status).toBe(400);
    expect(res.body['details']).toEqual([expect.objectContaining({ field })]);
    expect((await system.getPlan(body.planId)).status).toBe(404);
  });

  it('[UC-EX-1-01.6][bb] ids of exactly 64 characters are accepted', async () => {
    const res = await system.createPlan(planBody({ customerId: 'c'.repeat(64), orderId: 'o'.repeat(64) }));
    expect(res.status).toBe(202);
  });

  it('[UC-EX-1-01.6][bb] boundary values are accepted: amountMinor 1000 and 10000000', async () => {
    // Complements the outline: both bounds of the amount range are valid.
    for (const amountMinor of [1000, 10000000]) {
      const res = await system.createPlan(planBody({ customerId: 'c-1', amountMinor }));
      expect(res.status).toBe(202);
    }
  });

  // Given plan "P7" for customer "c-7" (limit 100000) and amountMinor 30000 was created
  // When the checkout sends the identical CreateInstallmentPlan for "P7" again
  // Then the response is 202 with the current status of "P7"
  // And exactly one InstallmentPlanCreated is published for "P7"
  // And only 30000 of the limit of "c-7" is reserved (a new plan for 70000 is still created)
  it('[UC-EX-1-01.7][bb] duplicate request is idempotent', async () => {
    const body = planBody({ customerId: 'c-7', amountMinor: 30000 });
    await system.createPlan(body);
    await system.outcomeEvent(body.planId);
    await system.waitForStatus(body.planId, 'ACTIVE');

    const again = await system.createPlan(body);

    expect(again).toEqual({ status: 202, body: { planId: body.planId, status: 'ACTIVE' } });
    expect(await system.events.settled(body.planId, 500)).toHaveLength(1);
    const rest = planBody({ customerId: 'c-7', amountMinor: 70000 });
    await system.createPlan(rest);
    expect((await system.outcomeEvent(rest.planId)).name).toBe('InstallmentPlanCreated');
  });

  // Given plan "P8" for amountMinor 30000 was created
  // When the checkout sends CreateInstallmentPlan "P8" with amountMinor 40000
  // Then the response is 409 with error "PLAN_ID_CONFLICT"
  // And no second event is published for "P8"
  it('[UC-EX-1-01.8][bb] same planId with a different body is a conflict', async () => {
    const body = planBody({ customerId: 'c-8', amountMinor: 30000 });
    await system.createPlan(body);
    await system.outcomeEvent(body.planId);

    const res = await system.createPlan({ ...body, amountMinor: 40000 });

    expect(res).toEqual({ status: 409, body: { error: 'PLAN_ID_CONFLICT' } });
    expect(await system.events.settled(body.planId, 500)).toHaveLength(1);
    expect((await system.getPlan(body.planId)).body['amountMinor']).toBe(30000);
  });
});

describe('UC-EX-1-02: Get the plan status', () => {
  // Outside the RFC scenarios: only the two documented routes exist.
  it.each([
    { method: 'GET', path: '/installment-plans' },
    { method: 'PUT', path: '/installment-plans' },
    { method: 'POST', path: '/installment-plans/x' },
    { method: 'GET', path: '/installment-plans/a/b' },
    { method: 'GET', path: '/v2/installment-plans/x' },
  ])('[UC-EX-1-02.1][bb] unknown route $method $path is 404 NOT_FOUND', async ({ method, path }) => {
    const res = await system.request(method, path);
    expect(res).toEqual({ status: 404, body: { error: 'NOT_FOUND' } });
  });

  // When the checkout requests GET /installment-plans/<random uuid>
  // Then the response is 404 with error "PLAN_NOT_FOUND"
  it('[UC-EX-1-02.1][bb] unknown plan', async () => {
    const res = await system.getPlan(crypto.randomUUID());
    expect(res).toEqual({ status: 404, body: { error: 'PLAN_NOT_FOUND' } });
  });
});
