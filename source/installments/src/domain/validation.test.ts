// Unit tests of CreateInstallmentPlan validation (fast tier for mutation testing).
import { describe, expect, it } from 'vitest';
import { isUuid, samePlanRequest, validateCreateInstallmentPlan } from './validation';

const valid = {
  planId: '3f1c2a7e-9b4d-4c1a-8e2f-0a1b2c3d4e5f',
  customerId: 'c-1',
  orderId: 'o-1',
  amountMinor: 30000,
  currency: 'EUR',
  installmentsCount: 3,
};

const fieldsOf = (input: unknown) => {
  const result = validateCreateInstallmentPlan(input);
  return result.ok ? [] : result.details.map((d) => d.field);
};

describe('validateCreateInstallmentPlan', () => {
  it('accepts a valid body and returns it', () => {
    expect(validateCreateInstallmentPlan(valid)).toEqual({ ok: true, value: valid });
  });

  it.each([null, undefined, 'x', 42, [], [valid]])('rejects a body that is not an object: %j', (input) => {
    expect(validateCreateInstallmentPlan(input)).toEqual({
      ok: false,
      details: [{ field: 'body', message: 'must be a JSON object' }],
    });
  });

  it.each([
    ['planId', 'not-a-uuid'],
    ['planId', 42],
    ['customerId', ''],
    ['customerId', 'c'.repeat(65)],
    ['customerId', 7],
    ['orderId', ''],
    ['orderId', 'o'.repeat(65)],
    ['amountMinor', 999],
    ['amountMinor', 10_000_001],
    ['amountMinor', 1500.5],
    ['amountMinor', '30000'],
    ['amountMinor', Number.MAX_SAFE_INTEGER + 2],
    ['currency', 'USD'],
    ['installmentsCount', 5],
    ['installmentsCount', '3'],
  ])('rejects %s = %j and names only that field', (field, value) => {
    expect(fieldsOf({ ...valid, [field]: value })).toEqual([field]);
  });

  it.each([
    ['amountMinor', 1000],
    ['amountMinor', 10_000_000],
    ['customerId', 'c'.repeat(64)],
    ['orderId', 'o'],
    ['installmentsCount', 4],
    ['installmentsCount', 6],
  ])('accepts the boundary %s = %j', (field, value) => {
    expect(fieldsOf({ ...valid, [field]: value })).toEqual([]);
  });

  it('rejects unknown fields and missing ones, each by name', () => {
    expect(validateCreateInstallmentPlan({ ...valid, promoCode: 'X' })).toEqual({
      ok: false,
      details: [{ field: 'promoCode', message: 'is not allowed' }],
    });
    const { orderId: _omit, ...withoutOrder } = valid;
    expect(fieldsOf(withoutOrder)).toEqual(['orderId']);
  });

  it('gives a message for every failing field', () => {
    const result = validateCreateInstallmentPlan({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details.map((d) => d.field)).toEqual([
        'planId',
        'customerId',
        'orderId',
        'amountMinor',
        'currency',
        'installmentsCount',
      ]);
      expect(result.details.map((d) => d.message)).toEqual([
        'must be a UUID',
        'must be 1..64 characters',
        'must be 1..64 characters',
        'must be an integer 1000..10000000',
        'must be EUR',
        'must be one of 3, 4, 6',
      ]);
    }
  });
});

describe('isUuid / samePlanRequest', () => {
  it('recognises UUIDs only', () => {
    expect(isUuid(valid.planId)).toBe(true);
    expect(isUuid(valid.planId.toUpperCase())).toBe(true);
    expect(isUuid(`${valid.planId}x`)).toBe(false);
    expect(isUuid(`x${valid.planId}`)).toBe(false);
    expect(isUuid(42)).toBe(false);
  });

  it('compares every field of the command', () => {
    const request = validateCreateInstallmentPlan(valid);
    if (!request.ok) throw new Error('fixture invalid');
    expect(samePlanRequest(request.value, { ...request.value })).toBe(true);
    for (const [field, other] of Object.entries({
      planId: '00000000-0000-4000-8000-000000000000',
      customerId: 'c-2',
      orderId: 'o-2',
      amountMinor: 30001,
      installmentsCount: 4,
    })) {
      expect(samePlanRequest(request.value, { ...request.value, [field]: other })).toBe(false);
    }
  });
});
