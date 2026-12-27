import { Check, Clock, MessageCircle } from 'lucide-react';
import { formatTime12h, formatTurnoverDetail } from '../lib/availability';
import { getConfirmationBadgeMeta } from '../lib/confirmationsLogic';
import { formatAed, formatShortDate, toWhatsAppUrl } from '../lib/format';
import { getDisplayGuestName } from '../lib/legacyContactParser';
import type {
  BookingListItem,
  TightTurnoverWarning,
} from '../types/bookings';

interface BookingCardProps {
  booking: BookingListItem;
  tightTurnovers?: TightTurnoverWarning[];
  knownPropertyCodes?: string[];
  onSelect: (booking: BookingListItem) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (bookingId: string) => void;
}

export function BookingCard({
  booking,
  tightTurnovers = [],
  knownPropertyCodes = [],
  onSelect,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: BookingCardProps) {
  const isCancelled = booking.status === 'cancelled';
  const isPending = booking.status === 'pending';
  const isFullyPaid = !isCancelled && !isPending && booking.pending_balance <= 0;
  const isHalfDay = booking.num_days === 0.5;

  const statusPillClass = isCancelled
    ? 'ops-pill ops-pill--terracotta'
    : isPending
      ? 'ops-pill ops-pill--pending'
      : isFullyPaid
        ? 'ops-pill ops-pill--sage'
        : 'ops-pill ops-pill--peach';

  const statusLabel = isCancelled
    ? 'Cancelled'
    : isPending
      ? 'Pending'
      : isFullyPaid
        ? 'Fully Paid'
        : 'Final Amount Pending';

  const guestName = getDisplayGuestName(
    booking.customer?.guest_name,
    knownPropertyCodes
  );
  const companyName = booking.customer?.company_name;
  const phone = booking.customer?.phone ?? '';
  const propertyName = booking.property?.name ?? 'Deleted Property';

  const checkInTimeLabel = formatTime12h(booking.check_in_time);
  const checkOutTimeLabel = formatTime12h(booking.check_out_time);

  const dateRange = isHalfDay
    ? `${formatShortDate(booking.check_in_date)} · ${checkInTimeLabel}–${checkOutTimeLabel}`
    : `${formatShortDate(booking.check_in_date)} ${checkInTimeLabel} → ${formatShortDate(booking.check_out_date)} ${checkOutTimeLabel}`;

  const whatsAppUrl = phone ? toWhatsAppUrl(phone) : '';
  const showTightTurnovers = !isCancelled && tightTurnovers.length > 0;

  const dayType = booking.day_type;
  const dayTypeSlug = dayType?.slug ?? '';
  const dayTypePillClass =
    dayTypeSlug === 'holiday'
      ? 'ops-pill ops-pill--peach'
      : dayTypeSlug === 'working_day'
        ? 'ops-pill'
        : 'ops-pill ops-pill--sky';
  const confBadge = !isCancelled ? getConfirmationBadgeMeta(booking) : null;

  function handleCardActivate() {
    if (selectionMode) {
      onToggleSelect?.(booking.id);
    } else {
      onSelect(booking);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selectionMode ? selected : undefined}
      onClick={handleCardActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardActivate();
        }
      }}
      className="ops-card ops-card--interactive cursor-pointer space-y-3 text-left"
      style={{
        borderColor:
          selectionMode && selected
            ? 'var(--color-forest-ink)'
            : 'var(--color-moss)',
        borderWidth: selectionMode && selected ? '2px' : '1px',
      }}
    >
      {/* Top Row: Selection circle (optional) + Booking ID pill + Payment Status pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {selectionMode && (
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors duration-150"
              style={{
                backgroundColor: selected
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-white)',
                borderColor: selected
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-moss)',
              }}
              aria-hidden="true"
            >
              {selected && (
                <Check
                  size={14}
                  strokeWidth={2.5}
                  style={{ color: 'var(--color-vivid-lime)' }}
                />
              )}
            </span>
          )}

          <span
            className="ops-pill ops-tabular"
            style={{
              backgroundColor: 'var(--color-bone)',
              color: 'var(--color-charcoal)',
              border: '1px solid var(--color-moss)',
            }}
          >
            #{booking.booking_code}
          </span>
        </div>

        <span className={statusPillClass}>{statusLabel}</span>
      </div>

      {/* Middle Row: Guest Name + Corporate badge + Property & Dates */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p
            className="text-[16px] font-semibold leading-snug"
            style={{ color: 'var(--color-charcoal)' }}
          >
            {guestName}
          </p>
          {companyName && (
            <span className="ops-pill ops-pill--sky">{companyName}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
          <span style={{ color: 'var(--color-graphite)' }}>{propertyName}</span>
          <span style={{ color: 'var(--color-moss)' }} aria-hidden="true">
            •
          </span>
          <span
            className="ops-tabular"
            style={{ color: 'var(--color-graphite)' }}
          >
            {dateRange}
          </span>
          {isHalfDay && <span className="ops-pill ops-pill--sky">Half-Day</span>}
        </div>

        {(dayType || (confBadge && confBadge.state !== 'not_sent')) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {dayType && (
              <span
                className={dayTypePillClass}
                style={
                  dayTypeSlug === 'working_day'
                    ? {
                        backgroundColor: 'var(--color-bone)',
                        color: 'var(--color-graphite)',
                        border: '1px solid var(--color-moss)',
                      }
                    : undefined
                }
              >
                {dayType.name}
              </span>
            )}
            {confBadge && confBadge.state !== 'not_sent' && (
              <span className={confBadge.pillClass}>{confBadge.shortLabel}</span>
            )}
          </div>
        )}
      </div>

      {showTightTurnovers && (
        <div
          className="rounded-[12px] border px-3 py-2 space-y-0.5"
          style={{
            backgroundColor: 'var(--color-peach)',
            borderColor: 'var(--color-moss)',
            color: 'var(--color-charcoal)',
          }}
        >
          {tightTurnovers.map((tw) => (
            <p
              key={`${tw.otherBookingId}-${tw.direction}`}
              className="ops-tabular flex items-start gap-1.5 text-[12px] font-medium leading-snug"
            >
              <Clock
                size={13}
                strokeWidth={2.2}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>Tight turnover: {formatTurnoverDetail(tw)}</span>
            </p>
          ))}
        </div>
      )}

      {/* Bottom Row: Amount & Balance + One-tap WhatsApp pill */}
      <div
        className="flex items-center justify-between gap-3 border-t pt-3"
        style={{ borderColor: 'var(--color-moss)' }}
      >
        <div className="min-w-0 space-y-0.5">
          <p
            className="ops-tabular text-[15px] font-semibold leading-tight"
            style={{ color: 'var(--color-charcoal)' }}
          >
            {formatAed(booking.customer_amount)}
          </p>
          <p
            className="ops-tabular text-[12px] font-medium leading-tight"
            style={{
              color: isCancelled
                ? booking.total_paid > 0
                  ? 'var(--color-forest-ink)'
                  : booking.total_paid < 0
                    ? 'var(--color-deep-rust)'
                    : booking.payments.some(
                          (p) => p.payment_type === 'refund' || p.amount < 0
                        )
                      ? 'var(--color-graphite)'
                      : 'var(--color-deep-rust)'
                : isPending
                  ? 'var(--color-deep-rust)'
                  : isFullyPaid
                    ? 'var(--color-forest-ink)'
                    : 'var(--color-graphite)',
            }}
          >
            {isCancelled
              ? booking.total_paid > 0
                ? `Retained: ${formatAed(booking.total_paid)}`
                : booking.total_paid < 0
                  ? `Net: ${formatAed(booking.total_paid)}`
                  : booking.payments.some(
                        (p) => p.payment_type === 'refund' || p.amount < 0
                      )
                    ? 'Refunded · AED 0'
                    : 'Booking cancelled'
              : isPending
                ? 'No advance paid'
                : isFullyPaid
                  ? 'Balance: AED 0'
                  : `Balance: ${formatAed(booking.pending_balance)}`}
          </p>
        </div>

        {whatsAppUrl && (
          <a
            href={whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="ops-pressable inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[12px] font-semibold no-underline"
            style={{
              backgroundColor: 'var(--color-sage)',
              color: 'var(--color-forest-ink)',
              border: '1px solid var(--color-moss)',
            }}
          >
            <MessageCircle size={14} strokeWidth={2} aria-hidden="true" />
            WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
