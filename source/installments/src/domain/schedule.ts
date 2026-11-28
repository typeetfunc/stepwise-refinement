import { DAYS_BETWEEN_INSTALLMENTS, type Installment } from './types';

const DAY_MS = 86_400_000;

/**
 * Splits `amountMinor` into `count` installments: base = floor(amount / count), the first
 * (amount mod count) installments get one more minor unit. Installment i is due
 * createdAt (UTC date) + 30·i days. (RFC EX-1, INV-EX-1-01..03)
 */
export function buildSchedule(amountMinor: number, count: number, createdAt: Date): Installment[] {
  const base = Math.floor(amountMinor / count);
  const remainder = amountMinor % count;
  const day0 = Date.UTC(createdAt.getUTCFullYear(), createdAt.getUTCMonth(), createdAt.getUTCDate());
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    dueDate: new Date(day0 + (index + 1) * DAYS_BETWEEN_INSTALLMENTS * DAY_MS).toISOString().slice(0, 10),
    amountMinor: base + (index < remainder ? 1 : 0),
  }));
}
