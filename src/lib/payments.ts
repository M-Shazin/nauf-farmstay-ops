import type { BookingStatus, PaymentType } from '../types/bookings';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export type NormalizedPaymentSubmission =
  | {
      ok: true;
      amount: number;
      paymentType: PaymentType;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Normalizes a payment/refund form entry:
 * - Choosing `refund` with a positive input (e.g. "500") stores `-500` with `paymentType: 'refund'`.
 * - Typing a negative input (e.g. "-500") under any tab auto-normalizes to `-500` with `paymentType: 'refund'`.
 * - Positive amounts under `advance` or `normal` stay strictly positive.
 */
export function normalizePaymentSubmission(
  rawAmount: string,
  selectedType: PaymentType
): NormalizedPaymentSubmission {
  const trimmed = rawAmount.trim();
  if (!trimmed) {
    return {
      ok: false,
      error:
        selectedType === 'refund'
          ? 'Enter a valid refund amount greater than 0.'
          : 'Enter a valid payment amount greater than 0.',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed === 0) {
    return {
      ok: false,
      error:
        selectedType === 'refund'
          ? 'Enter a valid refund amount greater than 0.'
          : 'Enter a valid payment amount greater than 0.',
    };
  }

  const magnitude = roundCurrency(Math.abs(parsed));
  if (magnitude <= 0) {
    return {
      ok: false,
      error:
        selectedType === 'refund'
          ? 'Enter a valid refund amount greater than 0.'
          : 'Enter a valid payment amount greater than 0.',
    };
  }

  if (selectedType === 'refund' || parsed < 0) {
    return {
      ok: true,
      amount: -magnitude,
      paymentType: 'refund',
    };
  }

  return {
    ok: true,
    amount: magnitude,
    paymentType: selectedType,
  };
}

export interface BookingPaymentSummary {
  totalPaid: number;
  totalCollected: number;
  totalRefunded: number;
  hasRefunds: boolean;
  pendingBalance: number;
}

export function computeBookingPaymentSummary(input: {
  status: BookingStatus;
  customer_amount: number;
  payments: ReadonlyArray<{ amount: number; payment_type: PaymentType }>;
}): BookingPaymentSummary {
  let rawTotalPaid = 0;
  let rawTotalCollected = 0;
  let rawTotalRefunded = 0;
  let hasRefunds = false;

  for (const payment of input.payments) {
    const amt = Number(payment.amount) || 0;
    rawTotalPaid += amt;
    if (amt > 0) {
      rawTotalCollected += amt;
    } else if (amt < 0) {
      rawTotalRefunded += Math.abs(amt);
      hasRefunds = true;
    }
    if (payment.payment_type === 'refund') {
      hasRefunds = true;
    }
  }

  const totalPaid = roundCurrency(rawTotalPaid);
  const totalCollected = roundCurrency(rawTotalCollected);
  const totalRefunded = roundCurrency(rawTotalRefunded);
  const pendingBalance =
    input.status === 'cancelled'
      ? 0
      : roundCurrency((Number(input.customer_amount) || 0) - totalPaid);

  return {
    totalPaid,
    totalCollected,
    totalRefunded,
    hasRefunds,
    pendingBalance,
  };
}
