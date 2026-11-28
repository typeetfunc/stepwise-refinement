export const CURRENCY = 'EUR';
export const INSTALLMENT_COUNTS = [3, 4, 6] as const;
export const MIN_AMOUNT_MINOR = 1000;
export const MAX_AMOUNT_MINOR = 10_000_000;
export const MAX_ID_LENGTH = 64;
export const DAYS_BETWEEN_INSTALLMENTS = 30;

/** Body of the command CreateInstallmentPlan@0.0.1. */
export interface CreateInstallmentPlan {
  planId: string;
  customerId: string;
  orderId: string;
  amountMinor: number;
  currency: typeof CURRENCY;
  installmentsCount: (typeof INSTALLMENT_COUNTS)[number];
}

export interface Installment {
  number: number;
  dueDate: string; // YYYY-MM-DD
  amountMinor: number;
}

export type PlanStatus = 'PENDING' | 'ACTIVE' | 'REJECTED';
export type RejectionReason = 'LIMIT_EXCEEDED';

/** State of a plan, as returned by GetInstallmentPlan@0.0.1. */
export interface PlanState extends CreateInstallmentPlan {
  status: PlanStatus;
  installments?: Installment[];
  reason?: RejectionReason;
}

export type ReservationOutcome = 'reserved' | 'rejected';
