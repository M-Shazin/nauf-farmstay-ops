import { formatTime12h } from './availability.ts';
import { formatAed, formatShortDate } from './format.ts';
import type { BookingListItem } from '../types/bookings';

export type ConfirmationBadgeState =
  | 'not_sent'
  | 'awaiting_guest'
  | 'reupload_requested'
  | 'check_id'
  | 'needs_resign'
  | 'id_deleted'
  | 'received';

export interface ConfirmationBadgeMeta {
  state: ConfirmationBadgeState;
  label: string;
  shortLabel: string;
  pillClass: string;
}

function normalizeTimeShort(t: string | null | undefined): string {
  const s = (t ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!match) return s;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function hasBookingChangedSinceSigned(booking: BookingListItem): boolean {
  const conf = booking.confirmation;
  const snap = conf?.booking_snapshot;
  if (!conf?.signed_at || !snap) return false;

  if (snap.property_id && booking.property_id && snap.property_id !== booking.property_id) {
    return true;
  }
  if (snap.check_in_date !== booking.check_in_date) return true;
  if (snap.check_out_date !== booking.check_out_date) return true;
  if (normalizeTimeShort(snap.check_in_time) !== normalizeTimeShort(booking.check_in_time)) {
    return true;
  }
  if (normalizeTimeShort(snap.check_out_time) !== normalizeTimeShort(booking.check_out_time)) {
    return true;
  }
  if (Number(snap.num_persons) !== Number(booking.num_persons)) return true;
  if (Math.abs(Number(snap.customer_amount) - Number(booking.customer_amount)) > 0.01) {
    return true;
  }
  if (
    snap.security_deposit !== undefined &&
    Math.abs(Number(snap.security_deposit) - Number(booking.security_deposit ?? 500)) > 0.01
  ) {
    return true;
  }
  return false;
}

export function getConfirmationBadgeState(
  booking: BookingListItem
): ConfirmationBadgeState {
  const conf = booking.confirmation;
  if (!conf) return 'not_sent';

  if (conf.status === 'id_reupload_requested') {
    return 'reupload_requested';
  }
  if (conf.status === 'sent') {
    return 'awaiting_guest';
  }
  if (hasBookingChangedSinceSigned(booking)) {
    return 'needs_resign';
  }
  if (conf.id_check_warning && !conf.id_deleted_at) {
    return 'check_id';
  }
  if (conf.id_deleted_at && !conf.id_front_path && !conf.id_back_path) {
    return 'id_deleted';
  }
  return 'received';
}

export function getConfirmationBadgeMeta(
  booking: BookingListItem
): ConfirmationBadgeMeta {
  const state = getConfirmationBadgeState(booking);
  switch (state) {
    case 'not_sent':
      return {
        state,
        label: 'Entry Form Not Sent',
        shortLabel: 'Form Not Sent',
        pillClass: 'ops-pill',
      };
    case 'awaiting_guest':
      return {
        state,
        label: 'Waiting for Guest',
        shortLabel: 'Awaiting ID',
        pillClass: 'ops-pill ops-pill--peach',
      };
    case 'reupload_requested':
      return {
        state,
        label: 'ID Re-upload Requested',
        shortLabel: 'Re-upload Needed',
        pillClass: 'ops-pill ops-pill--terracotta',
      };
    case 'check_id':
      return {
        state,
        label: 'Check ID Carefully',
        shortLabel: 'Check ID',
        pillClass: 'ops-pill ops-pill--peach',
      };
    case 'needs_resign':
      return {
        state,
        label: 'Details Changed Since Signed',
        shortLabel: 'Re-sign Needed',
        pillClass: 'ops-pill ops-pill--peach',
      };
    case 'id_deleted':
      return {
        state,
        label: 'Signed · ID Deleted',
        shortLabel: 'ID Deleted',
        pillClass: 'ops-pill ops-pill--sky',
      };
    case 'received':
      return {
        state,
        label: 'ID & Form Received',
        shortLabel: 'ID Received',
        pillClass: 'ops-pill ops-pill--sage',
      };
  }
}

export function buildEntryFormWhatsAppMessage(
  booking: BookingListItem,
  linkUrl: string
): string {
  const guestName = booking.customer?.guest_name?.trim() || 'Guest';
  const propertyName = booking.property?.name?.trim() || 'Nauf Farmstay';
  const checkIn = `${formatShortDate(booking.check_in_date)} (${formatTime12h(booking.check_in_time)})`;
  const checkOut = `${formatShortDate(booking.check_out_date)} (${formatTime12h(booking.check_out_time)})`;
  const deposit = Number(booking.security_deposit ?? 500);

  return [
    `Hello ${guestName},`,
    '',
    `To proceed with confirming your booking at *${propertyName}* (#${booking.booking_code}), please complete your Entry & Booking Agreement and upload your Emirates ID or Passport using the secure link below:`,
    '',
    linkUrl,
    '',
    `• Check-in: ${checkIn}`,
    `• Check-out: ${checkOut}`,
    `• Guests: ${booking.num_persons}`,
    `• Booking Amount: ${formatAed(booking.customer_amount)}`,
    `• Refundable Security Deposit: ${formatAed(deposit)} (payable at check-in, refunded at check-out)`,
    '',
    `Note: Your ID is stored privately and automatically deleted 2 days after check-out.`,
    '',
    `Thank you,`,
    `Nauf Farmstays`,
  ].join('\n');
}

export function buildIdReuploadWhatsAppMessage(
  booking: BookingListItem,
  linkUrl: string,
  reason?: string
): string {
  const guestName = booking.customer?.guest_name?.trim() || 'Guest';
  const propertyName = booking.property?.name?.trim() || 'Nauf Farmstay';
  const reasonLine = reason?.trim() ? `\nReason: ${reason.trim()}\n` : '';

  return [
    `Hello ${guestName},`,
    '',
    `Thank you for signing the entry form for *${propertyName}* (#${booking.booking_code}). We need a clearer photo of your ID to complete verification.${reasonLine}`,
    `Please upload your ID using this secure link (no need to sign the form again):`,
    '',
    linkUrl,
    '',
    `Thank you,`,
    `Nauf Farmstays`,
  ].join('\n');
}

export function buildBookingConfirmedWhatsAppMessage(
  booking: BookingListItem
): string {
  const guestName = booking.customer?.guest_name?.trim() || 'Guest';
  const propertyName = booking.property?.name?.trim() || 'Nauf Farmstay';
  const checkIn = `${formatShortDate(booking.check_in_date)} · ${formatTime12h(booking.check_in_time)}`;
  const checkOut = `${formatShortDate(booking.check_out_date)} · ${formatTime12h(booking.check_out_time)}`;
  const advancePaid = Math.max(0, Number(booking.total_paid) || 0);
  const balanceDue = Math.max(0, Number(booking.pending_balance) || 0);
  const deposit = Number(booking.security_deposit ?? 500);

  return [
    `Hello ${guestName},`,
    '',
    `Your booking with *Nauf Farmstays* is *CONFIRMED*!`,
    '',
    `• Booking Ref: #${booking.booking_code}`,
    `• Property: ${propertyName}`,
    `• Arrival: ${checkIn}`,
    `• Departure: ${checkOut}`,
    `• Guests: ${booking.num_persons}`,
    `• Booking Amount: ${formatAed(booking.customer_amount)}`,
    `• Advance Paid: ${formatAed(advancePaid)}`,
    `• Balance Due: ${formatAed(balanceDue)} (${booking.final_amount_medium})`,
    `• Refundable Security Deposit: ${formatAed(deposit)} (payable at check-in, refunded at check-out)`,
    '',
    `We look forward to hosting you!`,
    `Nauf Farmstays`,
  ].join('\n');
}
