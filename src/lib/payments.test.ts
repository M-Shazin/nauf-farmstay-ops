import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBookingPaymentSummary,
  normalizePaymentSubmission,
} from './payments.ts';

test('normalizePaymentSubmission keeps positive advance and normal payments positive', () => {
  assert.deepEqual(normalizePaymentSubmission('1000', 'advance'), {
    ok: true,
    amount: 1000,
    paymentType: 'advance',
  });
  assert.deepEqual(normalizePaymentSubmission(' 250.5 ', 'normal'), {
    ok: true,
    amount: 250.5,
    paymentType: 'normal',
  });
});

test('normalizePaymentSubmission stores refund mode inputs as negative refund amounts', () => {
  assert.deepEqual(normalizePaymentSubmission('500', 'refund'), {
    ok: true,
    amount: -500,
    paymentType: 'refund',
  });
  assert.deepEqual(normalizePaymentSubmission('-500', 'refund'), {
    ok: true,
    amount: -500,
    paymentType: 'refund',
  });
});

test('normalizePaymentSubmission auto-normalizes negative inputs under any tab to refund', () => {
  assert.deepEqual(normalizePaymentSubmission('-500', 'advance'), {
    ok: true,
    amount: -500,
    paymentType: 'refund',
  });
  assert.deepEqual(normalizePaymentSubmission('-125.75', 'normal'), {
    ok: true,
    amount: -125.75,
    paymentType: 'refund',
  });
});

test('normalizePaymentSubmission rejects empty, zero, and non-numeric values', () => {
  assert.equal(normalizePaymentSubmission('', 'normal').ok, false);
  assert.equal(normalizePaymentSubmission('   ', 'refund').ok, false);
  assert.equal(normalizePaymentSubmission('0', 'advance').ok, false);
  assert.equal(normalizePaymentSubmission('-0', 'refund').ok, false);
  assert.equal(normalizePaymentSubmission('abc', 'normal').ok, false);
});

test('computeBookingPaymentSummary computes confirmed booking balances accurately', () => {
  const summary = computeBookingPaymentSummary({
    status: 'confirmed',
    customer_amount: 4000,
    payments: [
      { amount: 1000, payment_type: 'advance' },
      { amount: 1500, payment_type: 'normal' },
    ],
  });

  assert.deepEqual(summary, {
    totalPaid: 2500,
    totalCollected: 2500,
    totalRefunded: 0,
    hasRefunds: false,
    pendingBalance: 1500,
  });
});

test('computeBookingPaymentSummary zeroes pendingBalance on cancelled bookings with no refund', () => {
  const summary = computeBookingPaymentSummary({
    status: 'cancelled',
    customer_amount: 4000,
    payments: [{ amount: 1000, payment_type: 'advance' }],
  });

  assert.deepEqual(summary, {
    totalPaid: 1000,
    totalCollected: 1000,
    totalRefunded: 0,
    hasRefunds: false,
    pendingBalance: 0,
  });
});

test('computeBookingPaymentSummary nets partial refunds on cancelled bookings', () => {
  const summary = computeBookingPaymentSummary({
    status: 'cancelled',
    customer_amount: 4000,
    payments: [
      { amount: 1000, payment_type: 'advance' },
      { amount: -500, payment_type: 'refund' },
    ],
  });

  assert.deepEqual(summary, {
    totalPaid: 500,
    totalCollected: 1000,
    totalRefunded: 500,
    hasRefunds: true,
    pendingBalance: 0,
  });
});

test('computeBookingPaymentSummary handles full refunds on cancelled bookings', () => {
  const summary = computeBookingPaymentSummary({
    status: 'cancelled',
    customer_amount: 4000,
    payments: [
      { amount: 1000, payment_type: 'advance' },
      { amount: -1000, payment_type: 'refund' },
    ],
  });

  assert.deepEqual(summary, {
    totalPaid: 0,
    totalCollected: 1000,
    totalRefunded: 1000,
    hasRefunds: true,
    pendingBalance: 0,
  });
});
