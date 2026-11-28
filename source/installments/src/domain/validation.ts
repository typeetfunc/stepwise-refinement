import {
  CURRENCY,
  INSTALLMENT_COUNTS,
  MAX_AMOUNT_MINOR,
  MAX_ID_LENGTH,
  MIN_AMOUNT_MINOR,
  type CreateInstallmentPlan,
} from './types';

export interface FieldError {
  field: string;
  message: string;
}

export type Validation = { ok: true; value: CreateInstallmentPlan } | { ok: false; details: FieldError[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = ['planId', 'customerId', 'orderId', 'amountMinor', 'currency', 'installmentsCount'];

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= MAX_ID_LENGTH;
}

/** Validates the body of CreateInstallmentPlan@0.0.1 (same rules as its catalog schema). */
export function validateCreateInstallmentPlan(input: unknown): Validation {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, details: [{ field: 'body', message: 'must be a JSON object' }] };
  }
  const body = input as Record<string, unknown>;
  const details: FieldError[] = [];
  if (!isUuid(body['planId'])) details.push({ field: 'planId', message: 'must be a UUID' });
  if (!isId(body['customerId']))
    details.push({ field: 'customerId', message: `must be 1..${MAX_ID_LENGTH} characters` });
  if (!isId(body['orderId'])) details.push({ field: 'orderId', message: `must be 1..${MAX_ID_LENGTH} characters` });
  const amount = body['amountMinor'];
  if (!Number.isSafeInteger(amount) || (amount as number) < MIN_AMOUNT_MINOR || (amount as number) > MAX_AMOUNT_MINOR) {
    details.push({ field: 'amountMinor', message: `must be an integer ${MIN_AMOUNT_MINOR}..${MAX_AMOUNT_MINOR}` });
  }
  if (body['currency'] !== CURRENCY) details.push({ field: 'currency', message: `must be ${CURRENCY}` });
  if (!(INSTALLMENT_COUNTS as readonly unknown[]).includes(body['installmentsCount'])) {
    details.push({ field: 'installmentsCount', message: `must be one of ${INSTALLMENT_COUNTS.join(', ')}` });
  }
  for (const key of Object.keys(body)) {
    if (!FIELDS.includes(key)) details.push({ field: key, message: 'is not allowed' });
  }
  if (details.length > 0) return { ok: false, details };
  // Ids are canonical: a UUID in any letter case is the same plan (R-source-003).
  const value = { ...(body as unknown as CreateInstallmentPlan), planId: (body['planId'] as string).toLowerCase() };
  return { ok: true, value };
}

/** True if both requests carry the same command (used for idempotency by planId). */
export function samePlanRequest(a: CreateInstallmentPlan, b: CreateInstallmentPlan): boolean {
  return FIELDS.every((field) => a[field as keyof CreateInstallmentPlan] === b[field as keyof CreateInstallmentPlan]);
}
