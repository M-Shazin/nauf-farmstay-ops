import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBookingConfirmedWhatsAppMessage,
  buildEntryFormWhatsAppMessage,
  buildIdReuploadWhatsAppMessage,
  getConfirmationBadgeState,
  hasBookingChangedSinceSigned,
} from './confirmationsLogic.ts';
import { toWhatsAppUrl } from './format.ts';
import type { BookingConfirmationRecord, BookingListItem } from '../types/bookings';

function makeBooking(overrides: Partial<BookingListItem> = {}): BookingListItem {
  return {
    id: 'b-1',
    booking_code: '2041/26',
    customer_id: 'c-1',
    property_id: 'p-1',
    check_in_date: '2026-12-28',
    check_in_time: '14:00:00',
    num_days: 1,
    check_out_date: '2026-12-29',
    check_out_time: '12:00:00',
    num_persons: 10,
    customer_amount: 2500,
    final_amount_medium: 'Bank Transfer',
    extra_expense: 0,
    extra_expense_description: null,
    security_deposit: 500,
    status: 'pending',
    day_type_id: 'dt-1',
    day_type_manual: false,
    day_type: null,
    created_by: 'u-1',
    created_at: '2026-12-23T08:00:00Z',
    updated_at: '2026-12-23T08:00:00Z',
    customer: {
      id: 'c-1',
      guest_name: 'Ahmed Ali',
      phone: '+971501234567',
      company_name: null,
      google_contact_resource_name: null,
      legacy_google_contact_name: null,
      legacy_property_codes: '',
      legacy_check_in_dates: '',
      legacy_snapshot_captured: false,
      created_at: '2026-12-23T08:00:00Z',
    },
    property: {
      id: 'p-1',
      name: 'Happiness Farm',
      property_code: 'HF',
      is_active: true,
    },
    payments: [],
    total_paid: 500,
    pending_balance: 2000,
    confirmation: null,
    ...overrides,
  };
}

function makeConfirmation(
  overrides: Partial<BookingConfirmationRecord> = {}
): BookingConfirmationRecord {
  return {
    id: 'conf-1',
    booking_id: 'b-1',
    status: 'received',
    token_purpose: 'full_confirmation',
    token_expires_at: null,
    token_sent_at: '2026-12-23T08:10:00Z',
    token_sent_by: 'u-1',
    reupload_reason: null,
    signed_at: '2026-12-23T08:25:00Z',
    signer_full_name: 'Ahmed Ali',
    guest_nationality: 'Emirati',
    adults_count: 6,
    children_count: 4,
    guest_requests: null,
    signature_path: 'b-1/sig.png',
    terms_version: 1,
    terms_snapshot: { title: 'Terms and Undertakings', clauses: [] },
    booking_snapshot: {
      booking_code: '2041/26',
      property_id: 'p-1',
      property_name: 'Happiness Farm',
      check_in_date: '2026-12-28',
      check_in_time: '14:00:00',
      check_out_date: '2026-12-29',
      check_out_time: '12:00:00',
      num_days: 1,
      num_persons: 10,
      customer_amount: 2500,
      advance_paid: 500,
      pending_balance: 2000,
      final_amount_medium: 'Bank Transfer',
      security_deposit: 500,
      guest_name: 'Ahmed Ali',
      guest_phone: '+971501234567',
    },
    id_document_type: 'emirates_id',
    id_front_path: 'b-1/front.jpg',
    id_back_path: 'b-1/back.jpg',
    id_uploaded_by: 'guest',
    id_uploaded_by_user_id: null,
    id_uploaded_at: '2026-12-23T08:25:00Z',
    id_check_warning: false,
    id_check_note: null,
    id_deleted_at: null,
    id_deletion_reason: null,
    confirmation_message_sent_at: null,
    confirmation_message_sent_by: null,
    created_at: '2026-12-23T08:10:00Z',
    updated_at: '2026-12-23T08:25:00Z',
    ...overrides,
  };
}

test('toWhatsAppUrl appends encoded text when provided', () => {
  assert.equal(toWhatsAppUrl('+971 50 123 4567'), 'https://wa.me/971501234567');
  assert.equal(
    toWhatsAppUrl('+971501234567', 'Hello Ahmed & Team'),
    'https://wa.me/971501234567?text=Hello%20Ahmed%20%26%20Team'
  );
});

test('hasBookingChangedSinceSigned detects schedule, amount, and deposit changes', () => {
  const unchanged = makeBooking({ confirmation: makeConfirmation() });
  assert.equal(hasBookingChangedSinceSigned(unchanged), false);

  const changedDeposit = makeBooking({
    security_deposit: 1000,
    confirmation: makeConfirmation(),
  });
  assert.equal(hasBookingChangedSinceSigned(changedDeposit), true);

  const changedDate = makeBooking({
    check_in_date: '2026-12-30',
    confirmation: makeConfirmation(),
  });
  assert.equal(hasBookingChangedSinceSigned(changedDate), true);

  const changedTimeFormatOnly = makeBooking({
    check_in_time: '14:00',
    confirmation: makeConfirmation(),
  });
  assert.equal(hasBookingChangedSinceSigned(changedTimeFormatOnly), false);
});

test('getConfirmationBadgeState returns expected state precedence', () => {
  assert.equal(getConfirmationBadgeState(makeBooking()), 'not_sent');
  assert.equal(
    getConfirmationBadgeState(makeBooking({ confirmation: makeConfirmation({ status: 'sent' }) })),
    'awaiting_guest'
  );
  assert.equal(
    getConfirmationBadgeState(
      makeBooking({ confirmation: makeConfirmation({ status: 'id_reupload_requested' }) })
    ),
    'reupload_requested'
  );
  assert.equal(
    getConfirmationBadgeState(makeBooking({ confirmation: makeConfirmation() })),
    'received'
  );
  assert.equal(
    getConfirmationBadgeState(
      makeBooking({ confirmation: makeConfirmation({ id_check_warning: true }) })
    ),
    'check_id'
  );
  assert.equal(
    getConfirmationBadgeState(
      makeBooking({
        customer_amount: 3000,
        confirmation: makeConfirmation({ id_check_warning: true }),
      })
    ),
    'needs_resign'
  );
  assert.equal(
    getConfirmationBadgeState(
      makeBooking({
        confirmation: makeConfirmation({
          id_front_path: null,
          id_back_path: null,
          id_deleted_at: '2026-12-31T03:00:00Z',
          id_deletion_reason: 'auto_post_stay',
        }),
      })
    ),
    'id_deleted'
  );
});

test('WhatsApp message builders include key booking and financial details', () => {
  const b = makeBooking();
  const entryMsg = buildEntryFormWhatsAppMessage(b, 'http://localhost:5174/c/abc123');
  assert.match(entryMsg, /Ahmed Ali/);
  assert.match(entryMsg, /Happiness Farm/);
  assert.match(entryMsg, /#2041\/26/);
  assert.match(entryMsg, /http:\/\/localhost:5174\/c\/abc123/);
  assert.match(entryMsg, /AED 500/);
  assert.match(entryMsg, /2 days after check-out/);

  const reuploadMsg = buildIdReuploadWhatsAppMessage(
    b,
    'http://localhost:5174/c/xyz789',
    'Blurry photo'
  );
  assert.match(reuploadMsg, /Blurry photo/);
  assert.match(reuploadMsg, /no need to sign the form again/i);
  assert.match(reuploadMsg, /http:\/\/localhost:5174\/c\/xyz789/);

  const confirmMsg = buildBookingConfirmedWhatsAppMessage(b);
  assert.match(confirmMsg, /CONFIRMED/);
  assert.match(confirmMsg, /AED 2,500/);
  assert.match(confirmMsg, /Advance Paid: AED 500/);
  assert.match(confirmMsg, /Balance Due: AED 2,000/);
  assert.match(confirmMsg, /Refundable Security Deposit: AED 500/);
});
