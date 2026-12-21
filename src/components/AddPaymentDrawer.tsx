import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { BANK_ACCOUNTS } from '../lib/constants';
import { formatAed } from '../lib/format';
import { normalizePaymentSubmission, roundCurrency } from '../lib/payments';
import { OpsSelect } from './OpsSelect';
import { BottomSheet } from './ViewportSheet';
import type {
  AddPaymentInput,
  BookingStatus,
  PaymentMedium,
  PaymentType,
} from '../types/bookings';

interface AddPaymentDrawerProps {
  bookingId: string;
  bookingCode: string;
  pendingBalance: number;
  bookingStatus?: BookingStatus;
  totalPaid?: number;
  recordedBy: string;
  onClose: () => void;
  onSavePayment: (input: AddPaymentInput) => Promise<void>;
}

export function AddPaymentDrawer({
  bookingId,
  bookingCode,
  pendingBalance,
  bookingStatus,
  totalPaid = 0,
  recordedBy,
  onClose,
  onSavePayment,
}: AddPaymentDrawerProps) {
  const defaultToRefund = bookingStatus === 'cancelled' && totalPaid > 0;

  const [amount, setAmount] = useState(
    defaultToRefund
      ? String(roundCurrency(totalPaid))
      : pendingBalance > 0
        ? String(pendingBalance)
        : ''
  );
  const [paymentType, setPaymentType] = useState<PaymentType>(
    defaultToRefund ? 'refund' : pendingBalance > 0 ? 'advance' : 'normal'
  );
  const [paymentMedium, setPaymentMedium] = useState<PaymentMedium>('cash');
  const [bankAccount, setBankAccount] = useState<string>(BANK_ACCOUNTS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedAmount = amount.trim();
  const isRefundMode =
    paymentType === 'refund' || trimmedAmount.startsWith('-');
  const numericAmount = Number(trimmedAmount);
  const hasNumericAmount =
    trimmedAmount !== '' &&
    Number.isFinite(numericAmount) &&
    numericAmount !== 0;
  const refundMagnitude = hasNumericAmount
    ? roundCurrency(Math.abs(numericAmount))
    : 0;
  const exceedsCollected =
    isRefundMode &&
    hasNumericAmount &&
    totalPaid >= 0 &&
    refundMagnitude > roundCurrency(totalPaid);

  function handleSelectType(nextType: PaymentType) {
    setPaymentType(nextType);
    setError(null);
    if (nextType === 'refund') {
      if (trimmedAmount.startsWith('-')) {
        setAmount(trimmedAmount.slice(1));
      }
    } else if (trimmedAmount.startsWith('-')) {
      setAmount(trimmedAmount.slice(1));
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const normalized = normalizePaymentSubmission(amount, paymentType);
    if (!normalized.ok) {
      setError(normalized.error);
      return;
    }

    if (paymentMedium === 'bank_transfer' && !bankAccount) {
      setError('Select a bank account for bank transfers.');
      return;
    }

    setSubmitting(true);
    try {
      await onSavePayment({
        bookingId,
        amount: normalized.amount,
        paymentType: normalized.paymentType,
        paymentMedium,
        bankAccount: paymentMedium === 'bank_transfer' ? bankAccount : null,
        recordedBy,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save payment.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BottomSheet
      zIndex={60}
      onBackdropClick={onClose}
      sheetBackgroundColor="var(--color-white)"
    >
      {({ isKeyboardOpen, isDesktop }) => (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-payment-title"
          className={`${
            isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
          } pointer-events-auto w-full max-w-[430px] md:max-w-[480px] max-h-full overflow-y-auto overscroll-contain rounded-t-[20px] md:rounded-[20px] border-t md:border px-4 md:px-6 pt-4 md:pt-5`}
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
            paddingBottom: isDesktop
              ? '24px'
              : isKeyboardOpen
                ? '12px'
                : 'max(20px, var(--safe-bottom))',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2
                id="add-payment-title"
                className="text-[18px] font-semibold"
                style={{
                  color: isRefundMode
                    ? 'var(--color-deep-rust)'
                    : 'var(--color-charcoal)',
                }}
              >
                {isRefundMode ? 'Record Refund' : 'Add Payment'}
              </h2>
              <p
                className="ops-tabular text-[12px] font-medium"
                style={{ color: 'var(--color-graphite)' }}
              >
                Booking #{bookingCode}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close payment drawer"
              className="flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-charcoal)',
              }}
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {error && (
              <div
                role="alert"
                className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
                style={{
                  backgroundColor: 'var(--color-terracotta)',
                  color: 'var(--color-deep-rust)',
                }}
              >
                {error}
              </div>
            )}

            <div>
              <span
                className="mb-1.5 block text-[12px] font-semibold"
                style={{ color: 'var(--color-graphite)' }}
              >
                Payment Type
              </span>
              <div
                className="grid grid-cols-3 gap-1 rounded-full border p-1"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  borderColor: 'var(--color-moss)',
                }}
              >
                {(
                  [
                    { id: 'advance', label: 'Advance' },
                    { id: 'normal', label: 'Normal' },
                    { id: 'refund', label: 'Refund' },
                  ] as const
                ).map((type) => {
                  const active =
                    type.id === 'refund'
                      ? isRefundMode
                      : !isRefundMode && paymentType === type.id;
                  const isRefundBtn = type.id === 'refund';

                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => handleSelectType(type.id)}
                      className="min-h-[40px] rounded-full border text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                      style={{
                        borderRadius: 'var(--radius-pill)',
                        backgroundColor: active
                          ? isRefundBtn
                            ? 'var(--color-terracotta)'
                            : 'var(--color-forest-ink)'
                          : 'transparent',
                        borderColor: active
                          ? isRefundBtn
                            ? 'var(--color-deep-rust)'
                            : 'var(--color-forest-ink)'
                          : 'transparent',
                        color: active
                          ? isRefundBtn
                            ? 'var(--color-deep-rust)'
                            : 'var(--color-bone)'
                          : 'var(--color-graphite)',
                      }}
                    >
                      {type.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="payment-amount"
                  className="block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  {isRefundMode ? 'Refund Amount (AED)' : 'Amount (AED)'}
                </label>

                {isRefundMode && totalPaid > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(roundCurrency(totalPaid)))}
                    className="ops-pill ops-tabular border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      borderColor: 'var(--color-moss)',
                      color: 'var(--color-charcoal)',
                    }}
                  >
                    Full refund ({formatAed(totalPaid)})
                  </button>
                )}
              </div>

              <div className="relative">
                <span
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[13px] font-semibold ops-tabular"
                  style={{
                    color: isRefundMode
                      ? 'var(--color-deep-rust)'
                      : 'var(--color-graphite)',
                  }}
                >
                  {isRefundMode ? '-AED' : 'AED'}
                </span>
                <input
                  id="payment-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setError(null);
                  }}
                  placeholder="0.00"
                  className="ops-input ops-tabular"
                  style={{ paddingLeft: isRefundMode ? '58px' : '52px' }}
                  disabled={submitting}
                  required
                />
              </div>

              {isRefundMode ? (
                <div className="space-y-1.5">
                  <p
                    className="ops-tabular text-[12px] font-medium"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    {hasNumericAmount
                      ? `Recorded as ${formatAed(-refundMagnitude)} in Payment History and CEO Insights.`
                      : 'Enter the amount returned to the guest (stored as negative).'}
                  </p>
                  {exceedsCollected && (
                    <div
                      role="status"
                      className="ops-tabular rounded-[14px] border px-3 py-2 text-[12px] font-medium"
                      style={{
                        backgroundColor: 'var(--color-peach)',
                        borderColor: '#c97a2b',
                        color: 'var(--color-charcoal)',
                      }}
                    >
                      Refund exceeds net collected ({formatAed(totalPaid)}).
                    </div>
                  )}
                </div>
              ) : (
                pendingBalance > 0 && (
                  <p
                    className="ops-tabular text-[12px] font-medium"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Remaining balance: {formatAed(pendingBalance)}
                  </p>
                )
              )}
            </div>

            <div>
              <span
                className="mb-1.5 block text-[12px] font-semibold"
                style={{ color: 'var(--color-graphite)' }}
              >
                {isRefundMode ? 'Refund Medium' : 'Payment Medium'}
              </span>
              <div
                className="relative grid grid-cols-2 gap-1 rounded-full border p-1"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  borderColor: 'var(--color-moss)',
                }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    width: 'calc(50% - 4px)',
                    backgroundColor: 'var(--color-forest-ink)',
                    transform:
                      paymentMedium === 'bank_transfer'
                        ? 'translateX(100%)'
                        : 'translateX(0)',
                  }}
                />
                {(
                  [
                    { id: 'cash', label: 'Cash' },
                    { id: 'bank_transfer', label: 'Bank Transfer' },
                  ] as const
                ).map((item) => {
                  const active = paymentMedium === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPaymentMedium(item.id)}
                      className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                      style={{
                        color: active
                          ? 'var(--color-bone)'
                          : 'var(--color-graphite)',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="ops-collapse"
              data-open={paymentMedium === 'bank_transfer'}
              aria-hidden={paymentMedium !== 'bank_transfer'}
            >
              <div>
                <label
                  htmlFor="payment-bank-account"
                  className="mb-1.5 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Bank Account
                </label>
                <OpsSelect
                  id="payment-bank-account"
                  value={bankAccount}
                  onChange={setBankAccount}
                  ariaLabel="Bank Account"
                  disabled={submitting || paymentMedium !== 'bank_transfer'}
                  tabIndex={paymentMedium === 'bank_transfer' ? 0 : -1}
                  options={BANK_ACCOUNTS.map((acct) => ({
                    value: acct,
                    label: acct,
                  }))}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={
                isRefundMode
                  ? 'flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-full border-0 text-[15px] font-semibold disabled:opacity-50'
                  : 'ops-btn-primary w-full'
              }
              style={
                isRefundMode
                  ? {
                      borderRadius: 'var(--radius-pill)',
                      backgroundColor: 'var(--color-deep-rust)',
                      color: 'var(--color-white)',
                    }
                  : undefined
              }
            >
              {isRefundMode
                ? submitting
                  ? 'Saving Refund...'
                  : 'Save Refund'
                : submitting
                  ? 'Saving Payment...'
                  : 'Save Payment'}
            </button>
          </form>
        </div>
      )}
    </BottomSheet>
  );
}
