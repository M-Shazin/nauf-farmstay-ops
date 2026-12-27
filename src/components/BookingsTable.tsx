import { Check, Clock, MessageCircle } from 'lucide-react';
import { formatTime12h, formatTurnoverDetail } from '../lib/availability';
import { getConfirmationBadgeMeta } from '../lib/confirmationsLogic';
import { formatAed, formatShortDate, toWhatsAppUrl } from '../lib/format';
import { getDisplayGuestName } from '../lib/legacyContactParser';
import type {
  BookingListItem,
  TightTurnoverWarning,
} from '../types/bookings';

interface BookingsTableProps {
  bookings: BookingListItem[];
  tightTurnoversByBookingId: Map<string, TightTurnoverWarning[]>;
  knownPropertyCodes: string[];
  onSelect: (booking: BookingListItem) => void;
  selectionMode?: boolean;
  selectedIdSet?: Set<string>;
  onToggleSelect?: (bookingId: string) => void;
}

export function BookingsTable({
  bookings,
  tightTurnoversByBookingId,
  knownPropertyCodes,
  onSelect,
  selectionMode = false,
  selectedIdSet,
  onToggleSelect,
}: BookingsTableProps) {
  return (
    <div className="ops-table-wrap">
      <div className="overflow-x-auto">
        <table className="ops-table">
          <thead>
            <tr>
              {selectionMode && <th className="w-10 text-center">Sel</th>}
              <th>Booking</th>
              <th>Guest</th>
              <th>Property</th>
              <th>Stay Dates</th>
              <th>Status</th>
              <th className="text-right">Amount &amp; Balance</th>
              <th className="text-right">Contact</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((booking) => {
              const isCancelled = booking.status === 'cancelled';
              const isPending = booking.status === 'pending';
              const isFullyPaid =
                !isCancelled && !isPending && booking.pending_balance <= 0;
              const isHalfDay = booking.num_days === 0.5;
              const selected = Boolean(selectedIdSet?.has(booking.id));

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
              const whatsAppUrl = phone ? toWhatsAppUrl(phone) : '';

              const checkInTimeLabel = formatTime12h(booking.check_in_time);
              const checkOutTimeLabel = formatTime12h(booking.check_out_time);

              const datePrimary = isHalfDay
                ? formatShortDate(booking.check_in_date)
                : `${formatShortDate(booking.check_in_date)} → ${formatShortDate(booking.check_out_date)}`;
              const timeSecondary = `${checkInTimeLabel} – ${checkOutTimeLabel}`;

              const tightTurnovers = !isCancelled
                ? (tightTurnoversByBookingId.get(booking.id) ?? [])
                : [];

              const dayType = booking.day_type;
              const dayTypeSlug = dayType?.slug ?? '';
              const dayTypePillClass =
                dayTypeSlug === 'holiday'
                  ? 'ops-pill ops-pill--peach'
                  : dayTypeSlug === 'working_day'
                    ? 'ops-pill'
                    : 'ops-pill ops-pill--sky';
              const confBadge = !isCancelled ? getConfirmationBadgeMeta(booking) : null;

              const balanceText = isCancelled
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
                    : `Bal: ${formatAed(booking.pending_balance)}`;

              const balanceColor = isCancelled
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
                    : 'var(--color-graphite)';

              function handleRowClick() {
                if (selectionMode) {
                  onToggleSelect?.(booking.id);
                } else {
                  onSelect(booking);
                }
              }

              return (
                <tr
                  key={booking.id}
                  data-interactive="true"
                  onClick={handleRowClick}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleRowClick();
                    }
                  }}
                  style={
                    selectionMode && selected
                      ? { backgroundColor: 'var(--color-sage)' }
                      : undefined
                  }
                >
                  {selectionMode && (
                    <td className="text-center">
                      <span
                        className="mx-auto flex h-5 w-5 items-center justify-center rounded-full border"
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
                            size={12}
                            strokeWidth={2.6}
                            style={{ color: 'var(--color-vivid-lime)' }}
                          />
                        )}
                      </span>
                    </td>
                  )}

                  {/* Booking Code & Day Type */}
                  <td className="whitespace-nowrap">
                    <div className="flex flex-col items-start gap-1">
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
                      {dayType && (
                        <span
                          className={`${dayTypePillClass} text-[11px] py-0.5 px-2`}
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
                        <span className={`${confBadge.pillClass} text-[11px] py-0.5 px-2`}>
                          {confBadge.shortLabel}
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Guest & Company */}
                  <td>
                    <div className="min-w-[150px] space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="text-[14px] font-semibold leading-snug"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {guestName}
                        </span>
                        {companyName && (
                          <span className="ops-pill ops-pill--sky text-[11px] py-0.5 px-2">
                            {companyName}
                          </span>
                        )}
                      </div>
                      {tightTurnovers.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {tightTurnovers.map((tw) => (
                            <span
                              key={`${tw.otherBookingId}-${tw.direction}`}
                              className="ops-tabular inline-flex items-center gap-1 rounded-[8px] border px-2 py-0.5 text-[11px] font-medium"
                              style={{
                                backgroundColor: 'var(--color-peach)',
                                borderColor: 'var(--color-moss)',
                                color: 'var(--color-charcoal)',
                              }}
                              title={`Tight turnover: ${formatTurnoverDetail(tw)}`}
                            >
                              <Clock size={11} strokeWidth={2.2} aria-hidden="true" />
                              Tight turnover
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </td>

                  {/* Property */}
                  <td>
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {propertyName}
                    </span>
                  </td>

                  {/* Stay Dates */}
                  <td className="whitespace-nowrap">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="ops-tabular text-[13px] font-medium"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {datePrimary}
                        </span>
                        {isHalfDay && (
                          <span className="ops-pill ops-pill--sky text-[11px] py-0.5 px-2">
                            Half-Day
                          </span>
                        )}
                      </div>
                      <div
                        className="ops-tabular text-[11.5px]"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {timeSecondary}
                      </div>
                    </div>
                  </td>

                  {/* Status */}
                  <td className="whitespace-nowrap">
                    <span className={statusPillClass}>{statusLabel}</span>
                  </td>

                  {/* Amount & Balance */}
                  <td className="whitespace-nowrap text-right">
                    <div
                      className="ops-tabular text-[14px] font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      {formatAed(booking.customer_amount)}
                    </div>
                    <div
                      className="ops-tabular text-[11.5px] font-medium"
                      style={{ color: balanceColor }}
                    >
                      {balanceText}
                    </div>
                  </td>

                  {/* Contact Action */}
                  <td className="whitespace-nowrap text-right">
                    {whatsAppUrl ? (
                      <a
                        href={whatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="ops-pressable inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold no-underline"
                        style={{
                          backgroundColor: 'var(--color-sage)',
                          color: 'var(--color-forest-ink)',
                          border: '1px solid var(--color-moss)',
                        }}
                      >
                        <MessageCircle size={13} strokeWidth={2} aria-hidden="true" />
                        WhatsApp
                      </a>
                    ) : (
                      <span
                        className="text-[12px]"
                        style={{ color: 'var(--color-graphite)', opacity: 0.55 }}
                      >
                        —
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
