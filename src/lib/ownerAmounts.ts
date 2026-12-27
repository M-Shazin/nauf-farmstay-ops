import { fetchAllRows, supabase } from './supabase';
import type { OwnerRateHistoryEntry } from './ownerDefaultAmount';
import {
  computeBookingPrepaidCoverage,
  computePropertyUnallocatedCredit,
  roundCurrency,
} from './ownerPaymentAllocation';
import type {
  BookingStatus,
  DayTypeSummary,
  PropertyOption,
} from '../types/bookings';
import type {
  CreateOwnerTransferInput,
  MatchedPrepaidUpdate,
  OwnerAmountsDataset,
  OwnerPayoutRecord,
  OwnerPayoutStatus,
  OwnerPendingBooking,
  OwnerPrepaidDateRecord,
  OwnerPropertyBooking,
  OwnerRecord,
  OwnerTransferBookingLink,
  OwnerTransferRecord,
  PropertyInternalOwnerRecord,
  PropertyOwnerSummary,
  RecordOwnerPaymentResult,
} from '../types/ownerAmounts';

interface RawBookingRow {
  id: string;
  booking_code: string;
  property_id: string;
  check_in_date: string;
  check_out_date: string;
  num_days: number | string;
  customer_amount: number | string | null;
  status: BookingStatus;
  created_at: string;
  day_type_id?: string | null;
  day_type_manual?: boolean | null;
  day_type?: DayTypeSummary | DayTypeSummary[] | null;
  customer:
    | { guest_name: string; company_name: string | null }
    | Array<{ guest_name: string; company_name: string | null }>
    | null;
  payments?: Array<{ amount: number | string }> | null;
}

interface RawPayoutRow {
  id: string;
  booking_id: string;
  owner_amount: number | string;
  updated_at: string;
}

interface RawTransferBookingRow {
  id: string;
  transfer_id: string;
  booking_id: string;
  allocated_amount?: number | string | null;
  check_in_date?: string | null;
  booking?:
    | { id: string; booking_code: string; check_in_date?: string | null }
    | Array<{ id: string; booking_code: string; check_in_date?: string | null }>
    | null;
  booking_code?: string | null;
}

interface RawPrepaidDateRow {
  id: string;
  property_id: string;
  transfer_id: string;
  stay_date: string;
  allocated_amount: number | string;
  matched_booking_id: string | null;
  matched_booking_code?: string | null;
  matched_booking?:
    | { id: string; booking_code: string }
    | Array<{ id: string; booking_code: string }>
    | null;
  matched_at: string | null;
  notes: string | null;
  created_at: string;
}

interface RawTransferRow {
  id: string;
  property_id: string;
  owner_id: string | null;
  amount_transferred: number | string;
  notes: string | null;
  created_at: string;
  recorded_by: string | null;
  owner_transfer_bookings: RawTransferBookingRow[] | null;
  prepaid_dates?: RawPrepaidDateRow[] | null;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function mapPrepaidDateRow(row: RawPrepaidDateRow): OwnerPrepaidDateRecord {
  const matchedBooking = unwrapSingle(row.matched_booking);
  return {
    id: row.id,
    property_id: row.property_id,
    transfer_id: row.transfer_id,
    stay_date: row.stay_date,
    allocated_amount: Number(row.allocated_amount) || 0,
    matched_booking_id: row.matched_booking_id ?? null,
    matched_booking_code:
      row.matched_booking_code ?? matchedBooking?.booking_code ?? null,
    matched_at: row.matched_at ?? null,
    notes: row.notes ?? null,
    created_at: row.created_at,
  };
}

function mapTransferBookingRow(
  row: RawTransferBookingRow
): OwnerTransferBookingLink {
  const booking = unwrapSingle(row.booking);
  return {
    id: row.id,
    transfer_id: row.transfer_id,
    booking_id: row.booking_id,
    booking_code: row.booking_code ?? booking?.booking_code ?? '—',
    allocated_amount: Number(row.allocated_amount) || 0,
    check_in_date: row.check_in_date ?? booking?.check_in_date ?? null,
  };
}

function mapTransferRow(row: RawTransferRow): OwnerTransferRecord {
  return {
    id: row.id,
    property_id: row.property_id,
    owner_id: row.owner_id,
    amount_transferred: Number(row.amount_transferred) || 0,
    notes: row.notes,
    created_at: row.created_at,
    recorded_by: row.recorded_by,
    bookings: (row.owner_transfer_bookings ?? []).map(mapTransferBookingRow),
    prepaid_dates: (row.prepaid_dates ?? []).map(mapPrepaidDateRow),
  };
}

export async function fetchOwnerAmountsDataset(): Promise<OwnerAmountsDataset> {
  const [
    propertiesRes,
    ownersRes,
    internalsRes,
    rawBookings,
    rawPayouts,
    rawTransfers,
    rawPrepaidDates,
  ] = await Promise.all([
    supabase
      .from('properties')
      .select('id, name, property_code, is_active, check_in, check_out')
      .order('name', { ascending: true }),
    supabase
      .from('owners')
      .select('id, name, created_at')
      .order('name', { ascending: true }),
    supabase
      .from('property_internal')
      .select('property_id, owner_id, owner_name'),
    fetchAllRows<RawBookingRow>(
      (from, to) =>
        supabase
          .from('bookings')
          .select(
            `
        id,
        booking_code,
        property_id,
        check_in_date,
        check_out_date,
        num_days,
        customer_amount,
        status,
        created_at,
        day_type_id,
        day_type_manual,
        day_type:day_types!bookings_day_type_id_fkey (
          id,
          slug,
          name,
          is_system
        ),
        customer:customers (
          guest_name,
          company_name
        ),
        payments (
          amount
        )
      `
          )
          .in('status', ['confirmed', 'cancelled'])
          .order('check_in_date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: RawBookingRow[] | null;
          error: { message?: string } | null;
        }>,
      'Failed to load bookings.'
    ),
    fetchAllRows<RawPayoutRow>(
      (from, to) =>
        supabase
          .from('owner_payouts')
          .select('id, booking_id, owner_amount, updated_at')
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: RawPayoutRow[] | null;
          error: { message?: string } | null;
        }>,
      'Failed to load owner payout amounts.'
    ),
    fetchAllRows<RawTransferRow>(
      (from, to) =>
        supabase
          .from('owner_transfers')
          .select(
            `
        id,
        property_id,
        owner_id,
        amount_transferred,
        notes,
        created_at,
        recorded_by,
        owner_transfer_bookings (
          id,
          transfer_id,
          booking_id,
          allocated_amount,
          booking:bookings (
            id,
            booking_code,
            check_in_date
          )
        )
      `
          )
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: RawTransferRow[] | null;
          error: { message?: string } | null;
        }>,
      'Failed to load owner transfers.'
    ),
    fetchAllRows<RawPrepaidDateRow>(
      (from, to) =>
        supabase
          .from('owner_prepaid_dates')
          .select(
            `
        id,
        property_id,
        transfer_id,
        stay_date,
        allocated_amount,
        matched_booking_id,
        matched_at,
        notes,
        created_at,
        matched_booking:bookings (
          id,
          booking_code
        )
      `
          )
          .order('stay_date', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: RawPrepaidDateRow[] | null;
          error: { message?: string } | null;
        }>,
      'Failed to load pre-paid dates.'
    ),
  ]);

  if (propertiesRes.error) {
    throw new Error(propertiesRes.error.message || 'Failed to load properties.');
  }
  if (ownersRes.error) {
    throw new Error(ownersRes.error.message || 'Failed to load owners.');
  }
  if (internalsRes.error) {
    throw new Error(
      internalsRes.error.message || 'Failed to load property owners.'
    );
  }

  const nonCancelledBookings = rawBookings.map((row) => {
    const customer = unwrapSingle(row.customer);
    return {
      id: row.id,
      booking_code: row.booking_code,
      property_id: row.property_id,
      guest_name: customer?.guest_name ?? 'Unknown Guest',
      company_name: customer?.company_name ?? null,
      check_in_date: row.check_in_date,
      check_out_date: row.check_out_date,
      num_days: Number(row.num_days) || 1,
      customer_amount: Number(row.customer_amount) || 0,
      total_paid: roundCurrency(
        (row.payments ?? []).reduce(
          (sum, p) => sum + (Number(p.amount) || 0),
          0
        )
      ),
      status: row.status,
      created_at: row.created_at,
      day_type_id: row.day_type_id ?? null,
      day_type_manual: Boolean(row.day_type_manual),
      day_type: unwrapSingle(row.day_type),
    };
  });

  const payouts: OwnerPayoutRecord[] = rawPayouts.map((row) => ({
    id: row.id,
    booking_id: row.booking_id,
    owner_amount: Number(row.owner_amount) || 0,
    updated_at: row.updated_at,
  }));

  const prepaidDates: OwnerPrepaidDateRecord[] =
    rawPrepaidDates.map(mapPrepaidDateRow);

  const transfers: OwnerTransferRecord[] = rawTransfers.map(mapTransferRow);

  return {
    properties: (propertiesRes.data ?? []) as PropertyOption[],
    owners: (ownersRes.data ?? []) as OwnerRecord[],
    propertyInternals: (internalsRes.data ??
      []) as PropertyInternalOwnerRecord[],
    nonCancelledBookings,
    payouts,
    transfers,
    prepaidDates,
  };
}

export function buildOwnerAmountsViewModel(dataset: OwnerAmountsDataset): {
  propertySummaries: PropertyOwnerSummary[];
  allPendingBookings: OwnerPendingBooking[];
  totalAmountPending: number;
  totalPendingPayments: number;
} {
  const ownerById = new Map<string, OwnerRecord>();
  for (const owner of dataset.owners) {
    ownerById.set(owner.id, owner);
  }

  const internalByPropertyId = new Map<string, PropertyInternalOwnerRecord>();
  for (const row of dataset.propertyInternals) {
    internalByPropertyId.set(row.property_id, row);
  }

  const propertyById = new Map<string, PropertyOption>();
  for (const property of dataset.properties) {
    propertyById.set(property.id, property);
  }

  const payoutByBookingId = new Map<string, number>();
  for (const payout of dataset.payouts) {
    payoutByBookingId.set(payout.booking_id, payout.owner_amount);
  }

  const prepaidDatesByTransferId = new Map<string, OwnerPrepaidDateRecord[]>();
  const prepaidDatesByPropertyId = new Map<string, OwnerPrepaidDateRecord[]>();
  const unmatchedPrepaidByPropertyId = new Map<
    string,
    OwnerPrepaidDateRecord[]
  >();
  for (const prepaid of dataset.prepaidDates) {
    const tList = prepaidDatesByTransferId.get(prepaid.transfer_id) ?? [];
    tList.push(prepaid);
    prepaidDatesByTransferId.set(prepaid.transfer_id, tList);

    const pList = prepaidDatesByPropertyId.get(prepaid.property_id) ?? [];
    pList.push(prepaid);
    prepaidDatesByPropertyId.set(prepaid.property_id, pList);

    if (prepaid.matched_booking_id === null) {
      const uList = unmatchedPrepaidByPropertyId.get(prepaid.property_id) ?? [];
      uList.push(prepaid);
      unmatchedPrepaidByPropertyId.set(prepaid.property_id, uList);
    }
  }

  const transferIdByBookingId = new Map<string, string>();
  const transfersByPropertyId = new Map<string, OwnerTransferRecord[]>();
  for (const transfer of dataset.transfers) {
    for (const link of transfer.bookings) {
      transferIdByBookingId.set(link.booking_id, transfer.id);
    }
    const enrichedTransfer: OwnerTransferRecord = {
      ...transfer,
      prepaid_dates: (
        prepaidDatesByTransferId.get(transfer.id) ?? transfer.prepaid_dates ?? []
      )
        .slice()
        .sort((a, b) => a.stay_date.localeCompare(b.stay_date)),
    };
    const list = transfersByPropertyId.get(transfer.property_id) ?? [];
    list.push(enrichedTransfer);
    transfersByPropertyId.set(transfer.property_id, list);
  }

  const pendingByPropertyId = new Map<string, OwnerPendingBooking[]>();
  const allBookingsByPropertyId = new Map<string, OwnerPropertyBooking[]>();
  const allPendingBookings: OwnerPendingBooking[] = [];

  for (const booking of dataset.nonCancelledBookings) {
    const hasOwnerPayoutRecord =
      payoutByBookingId.has(booking.id) ||
      transferIdByBookingId.has(booking.id);
    if (
      booking.status !== 'confirmed' &&
      !(booking.status === 'cancelled' && hasOwnerPayoutRecord)
    ) {
      continue;
    }

    const ownerAmount = payoutByBookingId.has(booking.id)
      ? (payoutByBookingId.get(booking.id) ?? null)
      : null;
    const transferId = transferIdByBookingId.get(booking.id) ?? null;
    const isPaid = transferId !== null;
    const payoutStatus: OwnerPayoutStatus = isPaid
      ? 'paid'
      : ownerAmount === null
        ? 'not_set'
        : 'unpaid';

    const coverage =
      isPaid || booking.status === 'cancelled'
        ? { coveredAmount: 0, coveredDates: [] as string[] }
        : computeBookingPrepaidCoverage(
            booking,
            unmatchedPrepaidByPropertyId.get(booking.property_id) ?? []
          );

    const baseItem: OwnerPendingBooking = {
      id: booking.id,
      booking_code: booking.booking_code,
      property_id: booking.property_id,
      property_name: propertyById.get(booking.property_id)?.name ?? 'Property',
      guest_name: booking.guest_name,
      company_name: booking.company_name,
      check_in_date: booking.check_in_date,
      check_out_date: booking.check_out_date,
      num_days: booking.num_days,
      status: booking.status,
      created_at: booking.created_at,
      owner_amount: ownerAmount,
      customer_amount: booking.customer_amount,
      total_paid: booking.total_paid,
      prepaid_covered_amount: coverage.coveredAmount,
      prepaid_covered_dates: coverage.coveredDates,
      day_type_id: booking.day_type_id ?? null,
      day_type_manual: booking.day_type_manual ?? false,
      day_type: booking.day_type ?? null,
    };

    const propertyItem: OwnerPropertyBooking = {
      ...baseItem,
      is_paid: isPaid,
      payout_status: payoutStatus,
      transfer_id: transferId,
    };

    const allPropList = allBookingsByPropertyId.get(booking.property_id) ?? [];
    allPropList.push(propertyItem);
    allBookingsByPropertyId.set(booking.property_id, allPropList);

    if (!isPaid) {
      allPendingBookings.push(baseItem);
      const propList = pendingByPropertyId.get(booking.property_id) ?? [];
      propList.push(baseItem);
      pendingByPropertyId.set(booking.property_id, propList);
    }
  }

  const propertySummaries: PropertyOwnerSummary[] = dataset.properties
    .map((property) => {
      const internal = internalByPropertyId.get(property.id);
      const ownerId = internal?.owner_id ?? null;
      const resolvedOwner = ownerId ? ownerById.get(ownerId) : null;
      const fallbackName = internal?.owner_name?.trim() || null;
      const ownerName = resolvedOwner?.name ?? fallbackName;

      const pendingBookings = pendingByPropertyId.get(property.id) ?? [];
      const allBookings = allBookingsByPropertyId.get(property.id) ?? [];
      const transfers = (transfersByPropertyId.get(property.id) ?? []).sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      const propertyPrepaidDates = (
        prepaidDatesByPropertyId.get(property.id) ?? []
      )
        .slice()
        .sort((a, b) => a.stay_date.localeCompare(b.stay_date));
      const unmatchedPrepaidDates = propertyPrepaidDates.filter(
        (item) => item.matched_booking_id === null
      );

      const totalPendingAmount = pendingBookings.reduce(
        (sum, b) => sum + (b.owner_amount ?? 0),
        0
      );
      const totalPaidAmount = transfers.reduce(
        (sum, t) => sum + t.amount_transferred,
        0
      );
      const unallocatedCredit = computePropertyUnallocatedCredit(
        transfers,
        propertyPrepaidDates
      );

      return {
        property,
        ownerId,
        ownerName,
        pendingBookings,
        allBookings,
        transfers,
        pendingCount: pendingBookings.length,
        totalPendingAmount,
        totalPaidAmount,
        unallocatedCredit,
        prepaidDates: propertyPrepaidDates,
        unmatchedPrepaidDates,
      };
    })
    .sort((a, b) => {
      if (b.pendingCount !== a.pendingCount) {
        return b.pendingCount - a.pendingCount;
      }
      if (b.totalPendingAmount !== a.totalPendingAmount) {
        return b.totalPendingAmount - a.totalPendingAmount;
      }
      return a.property.name.localeCompare(b.property.name);
    });

  const totalAmountPending = allPendingBookings.reduce(
    (sum, b) => sum + (b.owner_amount ?? 0),
    0
  );

  return {
    propertySummaries,
    allPendingBookings,
    totalAmountPending,
    totalPendingPayments: allPendingBookings.length,
  };
}

export async function upsertOwnerAmount(
  bookingId: string,
  ownerAmount: number
): Promise<OwnerPayoutRecord> {
  if (!Number.isFinite(ownerAmount) || ownerAmount < 0) {
    throw new Error('Owner amount must be 0 or greater.');
  }

  const { data, error } = await supabase
    .from('owner_payouts')
    .upsert(
      {
        booking_id: bookingId,
        owner_amount: ownerAmount,
      },
      { onConflict: 'booking_id' }
    )
    .select('id, booking_id, owner_amount, updated_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save owner amount.');
  }

  return {
    id: data.id,
    booking_id: data.booking_id,
    owner_amount: Number(data.owner_amount) || 0,
    updated_at: data.updated_at,
  };
}

export async function createOwner(name: string): Promise<OwnerRecord> {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error('Enter an owner name.');
  }

  const { data, error } = await supabase
    .from('owners')
    .insert({ name: cleanName })
    .select('id, name, created_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to add owner.');
  }

  return data as OwnerRecord;
}

export async function assignPropertyOwner(
  propertyId: string,
  ownerId: string | null,
  ownerName: string
): Promise<PropertyInternalOwnerRecord> {
  const { data, error } = await supabase
    .from('property_internal')
    .upsert(
      {
        property_id: propertyId,
        owner_id: ownerId,
        owner_name: ownerName.trim(),
      },
      { onConflict: 'property_id' }
    )
    .select('property_id, owner_id, owner_name')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to assign property owner.');
  }

  return data as PropertyInternalOwnerRecord;
}

export async function createOwnerTransfer(
  input: CreateOwnerTransferInput
): Promise<RecordOwnerPaymentResult> {
  if (!Number.isFinite(input.amountTransferred) || input.amountTransferred < 0) {
    throw new Error('Enter a payment amount of 0 or greater.');
  }

  const normalizedAmount = roundCurrency(input.amountTransferred);
  const normalizedAllocations = input.allocations.map((item) => {
    if (!Number.isFinite(item.ownerAmount) || item.ownerAmount < 0) {
      throw new Error(
        'Enter a valid owner amount of 0 or greater for every selected booking.'
      );
    }
    return {
      booking_id: item.bookingId,
      owner_amount: roundCurrency(item.ownerAmount),
    };
  });

  const normalizedPrepaidDates = (input.prepaidDates ?? []).map((item) => {
    if (!item.stayDate.trim()) {
      throw new Error('Select a valid date for every pre-paid entry.');
    }
    if (!Number.isFinite(item.ownerAmount) || item.ownerAmount < 0) {
      throw new Error(
        'Enter a valid amount of 0 or greater for every pre-paid date.'
      );
    }
    return {
      stay_date: item.stayDate.trim(),
      owner_amount: roundCurrency(item.ownerAmount),
      notes: item.notes?.trim() || null,
    };
  });

  if (
    normalizedAmount === 0 &&
    normalizedAllocations.length === 0 &&
    normalizedPrepaidDates.length === 0
  ) {
    throw new Error(
      'Enter a payment amount, select a booking, or add a pre-paid future date.'
    );
  }

  const cleanNotes = input.notes.trim() || null;

  const { data, error } = await supabase.rpc('record_owner_payment', {
    p_property_id: input.propertyId,
    p_owner_id: input.ownerId,
    p_amount_transferred: normalizedAmount,
    p_notes: cleanNotes,
    p_allocations: normalizedAllocations,
    p_prepaid_dates: normalizedPrepaidDates,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Failed to record owner payment.');
  }

  const payload = data as {
    transfer: {
      id: string;
      property_id: string;
      owner_id: string | null;
      amount_transferred: number | string;
      notes: string | null;
      created_at: string;
      recorded_by: string | null;
      bookings?: RawTransferBookingRow[] | null;
      prepaid_dates?: RawPrepaidDateRow[] | null;
    };
    payouts?: RawPayoutRow[] | null;
    prepaid_dates?: RawPrepaidDateRow[] | null;
    matched_prepaid_updates?: MatchedPrepaidUpdate[] | null;
  };

  const prepaidDates: OwnerPrepaidDateRecord[] = (
    payload.prepaid_dates ??
    payload.transfer.prepaid_dates ??
    []
  ).map(mapPrepaidDateRow);

  const transfer: OwnerTransferRecord = {
    id: payload.transfer.id,
    property_id: payload.transfer.property_id,
    owner_id: payload.transfer.owner_id,
    amount_transferred: Number(payload.transfer.amount_transferred) || 0,
    notes: payload.transfer.notes,
    created_at: payload.transfer.created_at,
    recorded_by: payload.transfer.recorded_by,
    bookings: (payload.transfer.bookings ?? []).map(mapTransferBookingRow),
    prepaid_dates: prepaidDates,
  };

  const payouts: OwnerPayoutRecord[] = (payload.payouts ?? []).map((row) => ({
    id: row.id,
    booking_id: row.booking_id,
    owner_amount: Number(row.owner_amount) || 0,
    updated_at: row.updated_at,
  }));

  return {
    transfer,
    payouts,
    prepaidDates,
    matchedPrepaidUpdates: payload.matched_prepaid_updates ?? [],
  };
}

export async function releaseOwnerPrepaidDate(
  prepaidDateId: string
): Promise<{
  id: string;
  property_id: string;
  stay_date: string;
  allocated_amount: number;
}> {
  const { data, error } = await supabase.rpc('release_owner_prepaid_date', {
    p_prepaid_date_id: prepaidDateId,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Failed to release pre-paid date.');
  }

  const row = data as {
    id: string;
    property_id: string;
    stay_date: string;
    allocated_amount: number | string;
  };

  return {
    id: row.id,
    property_id: row.property_id,
    stay_date: row.stay_date,
    allocated_amount: Number(row.allocated_amount) || 0,
  };
}

interface RawPropertyTransferHistoryRow {
  id: string;
  created_at: string;
  owner_transfer_bookings: Array<{
    booking_id: string;
    allocated_amount: number | string | null;
    booking:
      | {
          id: string;
          check_in_date: string;
          num_days: number | string;
          status: BookingStatus;
          day_type_id: string | null;
          day_type_manual: boolean | null;
          day_type: DayTypeSummary | DayTypeSummary[] | null;
          owner_payouts:
            | { owner_amount: number | string }
            | Array<{ owner_amount: number | string }>
            | null;
        }
      | Array<{
          id: string;
          check_in_date: string;
          num_days: number | string;
          status: BookingStatus;
          day_type_id: string | null;
          day_type_manual: boolean | null;
          day_type: DayTypeSummary | DayTypeSummary[] | null;
          owner_payouts:
            | { owner_amount: number | string }
            | Array<{ owner_amount: number | string }>
            | null;
        }>
      | null;
  }> | null;
}

interface RawPropertyPrepaidHistoryRow {
  id: string;
  transfer_id: string;
  stay_date: string;
  allocated_amount: number | string;
  created_at: string;
}

/**
 * CEO-only: fetches paid owner transfer bookings and pre-paid dates for a single property
 * to compute default owner payout amounts in BookingFormSheet.
 */
export async function fetchPropertyOwnerPaymentHistory(
  propertyId: string
): Promise<OwnerRateHistoryEntry[]> {
  if (!propertyId) return [];

  const [rawTransfers, rawPrepaid] = await Promise.all([
    fetchAllRows<RawPropertyTransferHistoryRow>(
      (from, to) =>
        supabase
          .from('owner_transfers')
          .select(
            `
        id,
        created_at,
        owner_transfer_bookings (
          booking_id,
          allocated_amount,
          booking:bookings (
            id,
            check_in_date,
            num_days,
            status,
            day_type_id,
            day_type_manual,
            day_type:day_types!bookings_day_type_id_fkey (
              id,
              slug,
              name,
              is_system
            ),
            owner_payouts (
              owner_amount
            )
          )
        )
      `
          )
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: RawPropertyTransferHistoryRow[] | null;
          error: { message?: string } | null;
        }>,
      'Failed to load property owner payment history.'
    ),
    fetchAllRows<RawPropertyPrepaidHistoryRow>(
      (from, to) =>
        supabase
          .from('owner_prepaid_dates')
          .select('id, transfer_id, stay_date, allocated_amount, created_at')
          .eq('property_id', propertyId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: RawPropertyPrepaidHistoryRow[] | null;
          error: { message?: string } | null;
        }>,
      'Failed to load property pre-paid date history.'
    ),
  ]);

  const transferCreatedAtById = new Map<string, string>();
  const entries: OwnerRateHistoryEntry[] = [];

  for (const transfer of rawTransfers) {
    transferCreatedAtById.set(transfer.id, transfer.created_at);

    for (const link of transfer.owner_transfer_bookings ?? []) {
      const booking = unwrapSingle(link.booking);
      if (!booking || booking.status === 'cancelled') continue;

      const payout = unwrapSingle(booking.owner_payouts);
      const payoutAmount =
        payout && payout.owner_amount !== null && payout.owner_amount !== undefined
          ? Number(payout.owner_amount)
          : Number(link.allocated_amount) || 0;

      if (!Number.isFinite(payoutAmount) || payoutAmount <= 0) continue;

      const dayType = unwrapSingle(booking.day_type);
      entries.push({
        kind: 'booking',
        paidAt: transfer.created_at,
        stayDate: booking.check_in_date,
        numDays: Number(booking.num_days) || 1,
        ownerAmount: payoutAmount,
        status: booking.status,
        dayTypeId: booking.day_type_id ?? null,
        dayTypeManual: Boolean(booking.day_type_manual),
        dayTypeName: dayType?.name ?? null,
      });
    }
  }

  for (const prepaid of rawPrepaid) {
    const amount = Number(prepaid.allocated_amount) || 0;
    if (amount <= 0) continue;

    entries.push({
      kind: 'prepaid_date',
      paidAt: transferCreatedAtById.get(prepaid.transfer_id) ?? prepaid.created_at,
      stayDate: prepaid.stay_date,
      numDays: 1,
      ownerAmount: amount,
    });
  }

  return entries;
}
