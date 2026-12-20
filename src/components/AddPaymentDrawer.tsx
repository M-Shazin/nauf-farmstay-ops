import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { BANK_ACCOUNTS } from '../lib/constants';
import { OpsSelect } from './OpsSelect';
import { BottomSheet } from './ViewportSheet';
import type {
  AddPaymentInput,
  PaymentMedium,
  PaymentType,
} from '../types/bookings';

interface AddPaymentDrawerProps {
  bookingId: string;
  bookingCode: string;
  pendingBalance: number;
  recordedBy: string;
  onClose: () => void;
  onSavePayment: (input: AddPaymentInput) => Promise<void>;
}

export function AddPaymentDrawer({
  bookingId,
  bookingCode,
  pendingBalance,
  recordedBy,
  onClose,
  onSavePayment,
}: AddPaymentDrawerProps) {
  const [amount, setAmount] = useState(
    pendingBalance > 0 ? String(pendingBalance) : ''
  );
  const [paymentType, setPaymentType] = useState<PaymentType>(
    pendingBalance > 0 ? 'advance' : 'normal'
  );
  const [paymentMedium, setPaymentMedium] = useState<PaymentMedium>('cash');
  const [bankAccount, setBankAccount] = useState<string>(BANK_ACCOUNTS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid payment amount greater than 0.');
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
        amount: parsedAmount,
        paymentType,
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
      {({ isKeyboardOpen }) => (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-payment-title"
          className="ops-animate-sheet-up pointer-events-auto w-full max-w-[430px] max-h-full overflow-y-auto overscroll-contain rounded-t-[20px] border-t px-4 pt-4"
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
            paddingBottom: isKeyboardOpen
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
              style={{ color: 'var(--color-charcoal)' }}
            >
              Add Payment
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
            <label
              htmlFor="payment-amount"
              className="mb-1.5 block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Amount (AED)
            </label>
            <input
              id="payment-amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="ops-input ops-tabular"
              disabled={submitting}
              required
            />
          </div>

          <div>
            <span
              className="mb-1.5 block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Payment Type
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
                    paymentType === 'normal'
                      ? 'translateX(100%)'
                      : 'translateX(0)',
                }}
              />
              {(['advance', 'normal'] as const).map((type) => {
                const active = paymentType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setPaymentType(type)}
                    className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                    style={{
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-graphite)',
                    }}
                  >
                    {type === 'advance' ? 'Advance' : 'Normal'}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span
              className="mb-1.5 block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Payment Medium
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
            className="ops-btn-primary w-full"
          >
            {submitting ? 'Saving Payment...' : 'Save Payment'}
          </button>
        </form>
        </div>
      )}
    </BottomSheet>
  );
}
