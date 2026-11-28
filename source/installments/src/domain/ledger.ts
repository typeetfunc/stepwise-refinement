import type { ReservationOutcome } from './types';

/**
 * Customer credit limits and reservations. A reservation is accepted only if
 * reserved + amount <= limit (INV-EX-1-04) and is idempotent by planId: asking again for
 * the same plan returns the first outcome and reserves nothing more.
 */
export class LimitsLedger {
  private readonly reserved = new Map<string, number>();
  private readonly outcomes = new Map<string, ReservationOutcome>();

  constructor(private readonly limitOf: (customerId: string) => number | undefined) {}

  limit(customerId: string): number {
    return this.limitOf(customerId) ?? 0;
  }

  reservedFor(customerId: string): number {
    return this.reserved.get(customerId) ?? 0;
  }

  reserve(planId: string, customerId: string, amountMinor: number): ReservationOutcome {
    const known = this.outcomes.get(planId);
    if (known) return known;
    const reserved = this.reservedFor(customerId);
    const outcome: ReservationOutcome = reserved + amountMinor <= this.limit(customerId) ? 'reserved' : 'rejected';
    if (outcome === 'reserved') this.reserved.set(customerId, reserved + amountMinor);
    this.outcomes.set(planId, outcome);
    return outcome;
  }
}
