import { fetchAllRows, supabase } from './supabase';
import { normalizePhoneE164 } from './format';
import { computeBookingPaymentSummary } from './payments';
import {
  DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME,
  DEFAULT_FULL_DAY_CHECK_IN_TIME,
  DEFAULT_FULL_DAY_CHECK_OUT_TIME,
  DEFAULT_HALF_DAY_CHECK_OUT_TIME,
  normalizeDbTime,
} from './availability';
import type {
  AddPaymentInput,
  BookingConfirmationRecord,
  BookingDeleteStatus,
  BookingListItem,
  BookingStatus,
  CreatePropertyBlockInput,
  CustomerRecord,
  DayTypeSummary,
  DeleteBookingResult,
  PaymentMedium,
  PaymentRecord,
  PaymentType,
  PropertyBlockRecord,
  PropertyBookingSlot,
  PropertyOption,
  SaveBookingInput,
} from '../types/bookings';

interface RawPaymentRow {
  id: string;
  booking_id: string;
  amount: number | string;
  payment_type: PaymentType;
  payment_medium: PaymentMedium;
  bank_account: string | null;
  paid_at: string;
  recorded_by: string | null;
  recorded_by_profile:
    | { full_name: string | null }
    | Array<{ full_name: string | null }>
    | null;
}

interface RawBookingRow {
  id: string;
  booking_code: string;
  customer_id: string;
  property_id: string;
  check_in_date: string;
  check_in_time: string | null;
  num_days: number | string;
  check_out_date: string;
  check_out_time: string | null;
  num_persons: number;
  customer_amount: number | string;
  final_amount_medium: string;
  extra_expense: number | string | null;
  extra_expense_description: string | null;
  security_deposit: number | string | null;
  status: BookingStatus;
  day_type_id: string | null;
  day_type_manual: boolean | null;
  day_type: DayTypeSummary | DayTypeSummary[] | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  customer: CustomerRecord | CustomerRecord[] | null;
  property: PropertyOption | PropertyOption[] | null;
  payments: RawPaymentRow[] | null;
  confirmation: BookingConfirmationRecord | BookingConfirmationRecord[] | null;
}

interface RawPropertySlotRow {
  id: string;
  booking_code: string;
  property_id: string;
  check_in_date: string;
  check_in_time: string | null;
  check_out_date: string;
  check_out_time: string | null;
  num_days: number | string;
  status: BookingStatus;
  customer:
    | { guest_name: string }
    | Array<{ guest_name: string }>
    | null;
}

interface RawPropertyBlockRow {
  id: string;
  property_id: string;
  start_date: string;
  end_date: string;
  is_full_day: boolean;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: string;
  created_by_profile:
    | { full_name: string | null }
    | Array<{ full_name: string | null }>
    | null;
}

function mapPropertyBlockRow(row: RawPropertyBlockRow): PropertyBlockRecord {
  const staff = unwrapSingle(row.created_by_profile);
  return {
    id: row.id,
    property_id: row.property_id,
    start_date: row.start_date,
    end_date: row.end_date,
    is_full_day: Boolean(row.is_full_day),
    start_time: normalizeDbTime(
      row.start_time,
      DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME
    ),
    end_time: normalizeDbTime(
      row.end_time,
      DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME
    ),
    reason: row.reason?.trim() ?? '',
    created_by: row.created_by,
    created_by_name: staff?.full_name ?? null,
    created_at: row.created_at,
  };
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function mapPaymentRow(row: RawPaymentRow): PaymentRecord {
  const staff = unwrapSingle(row.recorded_by_profile);
  return {
    id: row.id,
    booking_id: row.booking_id,
    amount: Number(row.amount) || 0,
    payment_type: row.payment_type,
    payment_medium: row.payment_medium,
    bank_account: row.bank_account,
    paid_at: row.paid_at,
    recorded_by: row.recorded_by,
    recorded_by_name: staff?.full_name ?? null,
  };
}

function mapBookingRow(row: RawBookingRow): BookingListItem {
  const customer = unwrapSingle(row.customer);
  const property = unwrapSingle(row.property);
  const payments = (row.payments ?? [])
    .map(mapPaymentRow)
    .sort(
      (a, b) =>
        new Date(a.paid_at).getTime() - new Date(b.paid_at).getTime()
    );

  const customerAmount = Number(row.customer_amount) || 0;
  const { totalPaid, pendingBalance } = computeBookingPaymentSummary({
    status: row.status,
    customer_amount: customerAmount,
    payments,
  });
  const numDays = Number(row.num_days) || 1;
  const fallbackCheckOutTime =
    numDays === 0.5
      ? DEFAULT_HALF_DAY_CHECK_OUT_TIME
      : DEFAULT_FULL_DAY_CHECK_OUT_TIME;

  return {
    id: row.id,
    booking_code: row.booking_code,
    customer_id: row.customer_id,
    property_id: row.property_id,
    check_in_date: row.check_in_date,
    check_in_time: normalizeDbTime(
      row.check_in_time,
      DEFAULT_FULL_DAY_CHECK_IN_TIME
    ),
    num_days: numDays,
    check_out_date: row.check_out_date,
    check_out_time: normalizeDbTime(row.check_out_time, fallbackCheckOutTime),
    num_persons: row.num_persons,
    customer_amount: customerAmount,
    final_amount_medium: row.final_amount_medium,
    extra_expense: Number(row.extra_expense) || 0,
    extra_expense_description: row.extra_expense_description ?? null,
    security_deposit:
      row.security_deposit === null || row.security_deposit === undefined
        ? 500
        : Number(row.security_deposit),
    status: row.status,
    day_type_id: row.day_type_id ?? '',
    day_type_manual: Boolean(row.day_type_manual),
    day_type: unwrapSingle(row.day_type),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    customer,
    property,
    payments,
    total_paid: totalPaid,
    pending_balance: pendingBalance,
    confirmation: unwrapSingle(row.confirmation),
  };
}

const BOOKING_SELECT = `
  id,
  booking_code,
  customer_id,
  property_id,
  check_in_date,
  check_in_time,
  num_days,
  check_out_date,
  check_out_time,
  num_persons,
  customer_amount,
  final_amount_medium,
  extra_expense,
  extra_expense_description,
  security_deposit,
  status,
  day_type_id,
  day_type_manual,
  created_by,
  created_at,
  updated_at,
  day_type:day_types!bookings_day_type_id_fkey (
    id,
    slug,
    name,
    is_system
  ),
  customer:customers (
    id,
    guest_name,
    phone,
    company_name,
    google_contact_resource_name,
    legacy_google_contact_name,
    legacy_property_codes,
    legacy_check_in_dates,
    legacy_snapshot_captured,
    created_at
  ),
  property:properties (
    id,
    name,
    property_code,
    is_active,
    check_in,
    check_out
  ),
  payments (
    id,
    booking_id,
    amount,
    payment_type,
    payment_medium,
    bank_account,
    paid_at,
    recorded_by,
    recorded_by_profile:profiles!payments_recorded_by_fkey (
      full_name
    )
  ),
  confirmation:booking_confirmations (
    id,
    booking_id,
    status,
    token_purpose,
    token_expires_at,
    token_sent_at,
    token_sent_by,
    reupload_reason,
    signed_at,
    signer_full_name,
    guest_nationality,
    adults_count,
    children_count,
    guest_requests,
    signature_path,
    terms_version,
    terms_snapshot,
    booking_snapshot,
    id_document_type,
    id_front_path,
    id_back_path,
    id_uploaded_by,
    id_uploaded_by_user_id,
    id_uploaded_at,
    id_check_warning,
    id_check_note,
    id_deleted_at,
    id_deletion_reason,
    confirmation_message_sent_at,
    confirmation_message_sent_by,
    created_at,
    updated_at
  )
`;

export async function fetchProperties(): Promise<PropertyOption[]> {
  const { data, error } = await supabase
    .from('properties')
    .select('id, name, property_code, is_active, check_in, check_out')
    .order('name', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Failed to load properties.');
  }

  return (data ?? []) as PropertyOption[];
}

export async function fetchPropertyActiveBookings(
  propertyId: string
): Promise<PropertyBookingSlot[]> {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      `
      id,
      booking_code,
      property_id,
      check_in_date,
      check_in_time,
      check_out_date,
      check_out_time,
      num_days,
      status,
      customer:customers (
        guest_name
      )
    `
    )
    .eq('property_id', propertyId)
    .neq('status', 'cancelled')
    .order('check_in_date', { ascending: true })
    .order('check_in_time', { ascending: true });

  if (error) {
    throw new Error(
      error.message || 'Failed to load property availability.'
    );
  }

  return ((data ?? []) as unknown as RawPropertySlotRow[]).map((row) => {
    const customer = unwrapSingle(row.customer);
    const numDays = Number(row.num_days) || 1;
    const fallbackOut =
      numDays === 0.5
        ? DEFAULT_HALF_DAY_CHECK_OUT_TIME
        : DEFAULT_FULL_DAY_CHECK_OUT_TIME;

    return {
      id: row.id,
      booking_code: row.booking_code,
      property_id: row.property_id,
      check_in_date: row.check_in_date,
      check_in_time: normalizeDbTime(
        row.check_in_time,
        DEFAULT_FULL_DAY_CHECK_IN_TIME
      ),
      check_out_date: row.check_out_date,
      check_out_time: normalizeDbTime(row.check_out_time, fallbackOut),
      num_days: numDays,
      status: row.status,
      guest_name: customer?.guest_name ?? 'Guest',
    };
  });
}

export async function fetchBookings(): Promise<BookingListItem[]> {
  const rows = await fetchAllRows<RawBookingRow>(
    (from, to) =>
      supabase
        .from('bookings')
        .select(BOOKING_SELECT)
        .order('check_in_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to) as unknown as PromiseLike<{
        data: RawBookingRow[] | null;
        error: { message?: string } | null;
      }>,
    'Failed to load bookings.'
  );

  return rows.map(mapBookingRow);
}

export async function searchCustomers(
  query: string
): Promise<CustomerRecord[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const sanitized = trimmed.replace(/[,%()]/g, '');
  if (!sanitized) return [];

  const { data, error } = await supabase
    .from('customers')
    .select(
      'id, guest_name, phone, company_name, google_contact_resource_name, legacy_google_contact_name, legacy_property_codes, legacy_check_in_dates, legacy_snapshot_captured, created_at'
    )
    .or(`guest_name.ilike.%${sanitized}%,phone.ilike.%${sanitized}%`)
    .order('created_at', { ascending: false })
    .limit(8);

  if (error) {
    throw new Error(error.message || 'Customer search failed.');
  }

  return (data ?? []) as CustomerRecord[];
}

async function resolveCustomerId(input: SaveBookingInput): Promise<string> {
  const normalizedPhone = normalizePhoneE164(input.guestPhone);
  const cleanName = input.guestName.trim();
  const cleanCompany = input.companyName.trim() || null;

  if (!cleanName) {
    throw new Error('Guest Name is required.');
  }
  if (!normalizedPhone || normalizedPhone.replace(/\D/g, '').length < 7) {
    throw new Error('Enter a valid Guest Phone number.');
  }

  const linkPatch: Record<string, unknown> = {};
  if (input.googleContactResourceName !== undefined) {
    linkPatch.google_contact_resource_name = input.googleContactResourceName;
  }
  if (input.legacyGoogleContactName !== undefined) {
    linkPatch.legacy_google_contact_name = input.legacyGoogleContactName;
  }
  if (input.legacyPropertyCodes !== undefined) {
    linkPatch.legacy_property_codes = input.legacyPropertyCodes
      .trim()
      .toUpperCase()
      .replace(/\s+/g, ' ');
  }
  if (input.legacyCheckInDates !== undefined) {
    linkPatch.legacy_check_in_dates = input.legacyCheckInDates
      .trim()
      .replace(/\s+/g, ' ');
  }
  if (input.legacySnapshotCaptured !== undefined) {
    linkPatch.legacy_snapshot_captured = input.legacySnapshotCaptured;
  }

  if (input.customerId) {
    const { error: updateErr } = await supabase
      .from('customers')
      .update({
        guest_name: cleanName,
        phone: normalizedPhone,
        company_name: cleanCompany,
        ...linkPatch,
      })
      .eq('id', input.customerId);

    if (updateErr) {
      throw new Error(updateErr.message || 'Failed to update customer.');
    }
    return input.customerId;
  }

  // Check if a customer with this normalized E.164 phone already exists
  const { data: existing, error: lookupErr } = await supabase
    .from('customers')
    .select('id')
    .eq('phone', normalizedPhone)
    .maybeSingle();

  if (lookupErr) {
    throw new Error(lookupErr.message || 'Failed to check existing customer.');
  }

  if (existing?.id) {
    const { error: updateErr } = await supabase
      .from('customers')
      .update({
        guest_name: cleanName,
        company_name: cleanCompany,
        ...linkPatch,
      })
      .eq('id', existing.id);

    if (updateErr) {
      throw new Error(updateErr.message || 'Failed to update existing customer.');
    }
    return existing.id;
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('customers')
    .insert({
      guest_name: cleanName,
      phone: normalizedPhone,
      company_name: cleanCompany,
      ...linkPatch,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    throw new Error(insertErr?.message || 'Failed to create customer.');
  }

  return inserted.id;
}

export async function saveBooking(
  input: SaveBookingInput
): Promise<BookingListItem> {
  const customerId = await resolveCustomerId(input);

  const payload: Record<string, unknown> = {
    customer_id: customerId,
    property_id: input.propertyId,
    check_in_date: input.checkInDate,
    check_in_time: input.checkInTime,
    num_days: input.numDays,
    check_out_date: input.checkOutDate,
    check_out_time: input.checkOutTime,
    num_persons: input.numPersons,
    customer_amount: input.customerAmount,
    final_amount_medium: input.finalAmountMedium,
    extra_expense: input.extraExpense,
    extra_expense_description: input.extraExpenseDescription.trim() || null,
    security_deposit:
      input.securityDeposit !== undefined && Number.isFinite(input.securityDeposit)
        ? Math.max(0, input.securityDeposit)
        : 500,
    status: input.status,
  };

  if (input.dayTypeManual !== undefined) {
    payload.day_type_manual = input.dayTypeManual;
    if (input.dayTypeManual && input.dayTypeId) {
      payload.day_type_id = input.dayTypeId;
    }
  }

  if (input.bookingId) {
    const { data, error } = await supabase
      .from('bookings')
      .update(payload)
      .eq('id', input.bookingId)
      .select(BOOKING_SELECT)
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Failed to update booking.');
    }
    return mapBookingRow(data as unknown as RawBookingRow);
  }

  const { data, error } = await supabase
    .from('bookings')
    .insert({
      ...payload,
      created_by: input.createdBy,
    })
    .select(BOOKING_SELECT)
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save booking.');
  }

  return mapBookingRow(data as unknown as RawBookingRow);
}

export async function fetchBookingById(
  bookingId: string
): Promise<BookingListItem> {
  const { data, error } = await supabase
    .from('bookings')
    .select(BOOKING_SELECT)
    .eq('id', bookingId)
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to load booking details.');
  }

  return mapBookingRow(data as unknown as RawBookingRow);
}

const PROPERTY_BLOCK_SELECT = `
  id,
  property_id,
  start_date,
  end_date,
  is_full_day,
  start_time,
  end_time,
  reason,
  created_by,
  created_at,
  created_by_profile:profiles!property_blocks_created_by_fkey (
    full_name
  )
`;

export async function fetchPropertyBlocks(
  propertyId: string
): Promise<PropertyBlockRecord[]> {
  const { data, error } = await supabase
    .from('property_blocks')
    .select(PROPERTY_BLOCK_SELECT)
    .eq('property_id', propertyId)
    .order('start_date', { ascending: true })
    .order('start_time', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Failed to load blocked dates.');
  }

  return ((data ?? []) as unknown as RawPropertyBlockRow[]).map(
    mapPropertyBlockRow
  );
}

export async function createPropertyBlock(
  input: CreatePropertyBlockInput
): Promise<PropertyBlockRecord> {
  const { data, error } = await supabase
    .from('property_blocks')
    .insert({
      property_id: input.propertyId,
      start_date: input.startDate,
      end_date: input.endDate,
      is_full_day: input.isFullDay,
      start_time: input.isFullDay
        ? DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME
        : input.startTime,
      end_time: input.isFullDay
        ? DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME
        : input.endTime,
      reason: input.reason.trim(),
      created_by: input.createdBy,
    })
    .select(PROPERTY_BLOCK_SELECT)
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to block dates.');
  }

  return mapPropertyBlockRow(data as unknown as RawPropertyBlockRow);
}

export async function deletePropertyBlock(blockId: string): Promise<void> {
  const { error } = await supabase
    .from('property_blocks')
    .delete()
    .eq('id', blockId);

  if (error) {
    throw new Error(error.message || 'Failed to unblock dates.');
  }
}

export async function addPayment(
  input: AddPaymentInput
): Promise<PaymentRecord> {
  const { data, error } = await supabase
    .from('payments')
    .insert({
      booking_id: input.bookingId,
      amount: input.amount,
      payment_type: input.paymentType,
      payment_medium: input.paymentMedium,
      bank_account:
        input.paymentMedium === 'bank_transfer' ? input.bankAccount : null,
      recorded_by: input.recordedBy,
    })
    .select(
      `
      id,
      booking_id,
      amount,
      payment_type,
      payment_medium,
      bank_account,
      paid_at,
      recorded_by,
      recorded_by_profile:profiles!payments_recorded_by_fkey (
        full_name
      )
    `
    )
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to record payment.');
  }

  return mapPaymentRow(data as unknown as RawPaymentRow);
}

export async function checkBookingDeleteStatus(
  bookingId: string
): Promise<BookingDeleteStatus> {
  const { data, error } = await supabase.rpc('get_booking_delete_status', {
    p_booking_id: bookingId,
  });

  if (error || !data) {
    throw new Error(
      error?.message || 'Failed to verify whether booking can be deleted.'
    );
  }

  const row = data as Record<string, unknown>;
  return {
    can_delete: Boolean(row.can_delete),
    block_reason:
      typeof row.block_reason === 'string' && row.block_reason.trim()
        ? row.block_reason
        : null,
  };
}

export async function deleteBooking(
  bookingId: string
): Promise<DeleteBookingResult> {
  const { data, error } = await supabase.rpc('delete_booking', {
    p_booking_id: bookingId,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Failed to delete booking.');
  }

  const row = data as Record<string, unknown>;
  return {
    deleted_id: String(row.deleted_id ?? bookingId),
    booking_code: String(row.booking_code ?? ''),
    customer_id: String(row.customer_id ?? ''),
    payments_deleted: Number(row.payments_deleted) || 0,
  };
}
