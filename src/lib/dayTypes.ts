import type {
  BulkUpdateBookingsInput,
  BulkUpdateBookingsResult,
  DayTypeRecord,
  DayTypeUsage,
  DeleteDayTypeResult,
  SpecialDayRecord,
} from '../types/bookings';

interface RawSpecialDayRow {
  date: string;
  day_type_id: string;
  note: string | null;
  created_by: string | null;
  updated_at: string;
  day_type: DayTypeRecord | DayTypeRecord[] | null;
}

const MAX_SPECIAL_DAY_RANGE_DAYS = 31;

async function getSupabase() {
  const { supabase } = await import('./supabase');
  return supabase;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function toDayTypeSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `day_type_${Date.now()}`;
}

function mapSpecialDayRow(row: RawSpecialDayRow): SpecialDayRecord {
  return {
    date: row.date,
    day_type_id: row.day_type_id,
    note: row.note ?? null,
    created_by: row.created_by ?? null,
    updated_at: row.updated_at,
    day_type: unwrapSingle(row.day_type),
  };
}

function parseIsoDateParts(
  isoDate: string
): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return null;
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function expandIsoDateRange(startDate: string, endDate: string): string[] {
  const startParts = parseIsoDateParts(startDate);
  const endParts = parseIsoDateParts(endDate);
  if (!startParts || !endParts) {
    throw new Error('Select valid start and end dates.');
  }
  if (endDate < startDate) {
    throw new Error('End date must be on or after start date.');
  }

  const dates: string[] = [];
  const cursor = new Date(
    Date.UTC(startParts.year, startParts.month - 1, startParts.day)
  );
  const endUtc = Date.UTC(endParts.year, endParts.month - 1, endParts.day);

  while (cursor.getTime() <= endUtc) {
    dates.push(cursor.toISOString().slice(0, 10));
    if (dates.length > MAX_SPECIAL_DAY_RANGE_DAYS) {
      throw new Error(
        `Special day range cannot exceed ${MAX_SPECIAL_DAY_RANGE_DAYS} days.`
      );
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

/**
 * Resolves the automatic Day Type preview for a check-in date:
 * 1) Matching special day overrides weekday default
 * 2) Friday (5) or Saturday (6) -> 'holiday'
 * 3) Sunday (0)..Thursday (4) -> 'working_day'
 */
export function resolvePreviewDayType(
  checkInDate: string,
  dayTypes: DayTypeRecord[],
  specialDays: SpecialDayRecord[]
): DayTypeRecord | null {
  const parts = parseIsoDateParts(checkInDate);
  if (!parts) return null;

  const special = specialDays.find((sd) => sd.date === checkInDate);
  if (special) {
    return (
      dayTypes.find((dt) => dt.id === special.day_type_id) ??
      special.day_type ??
      null
    );
  }

  const dow = new Date(parts.year, parts.month - 1, parts.day).getDay();
  const targetSlug = dow === 5 || dow === 6 ? 'holiday' : 'working_day';
  return dayTypes.find((dt) => dt.slug === targetSlug) ?? null;
}

export async function fetchDayTypes(): Promise<DayTypeRecord[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('day_types')
    .select('id, slug, name, is_system, sort_order, created_by, created_at')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Failed to load day types.');
  }

  return (data ?? []) as DayTypeRecord[];
}

export async function createCustomDayType(
  name: string
): Promise<DayTypeRecord> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Enter a day type name.');
  }

  const supabase = await getSupabase();
  const slug = toDayTypeSlug(trimmed);

  const { data, error } = await supabase
    .from('day_types')
    .insert({
      slug,
      name: trimmed,
      is_system: false,
      sort_order: 100,
    })
    .select('id, slug, name, is_system, sort_order, created_by, created_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      if (error.message.includes('slug')) {
        const retrySlug = `${slug}_${Date.now().toString(36)}`;
        const retry = await supabase
          .from('day_types')
          .insert({
            slug: retrySlug,
            name: trimmed,
            is_system: false,
            sort_order: 100,
          })
          .select(
            'id, slug, name, is_system, sort_order, created_by, created_at'
          )
          .single();
        if (!retry.error && retry.data) {
          return retry.data as DayTypeRecord;
        }
        if (retry.error?.code === '23505') {
          throw new Error('A day type with this name already exists.');
        }
        throw new Error(retry.error?.message || 'Failed to create day type.');
      }
      throw new Error('A day type with this name already exists.');
    }
    throw new Error(error.message || 'Failed to create day type.');
  }

  if (!data) {
    throw new Error('Failed to create day type.');
  }

  return data as DayTypeRecord;
}

export async function renameCustomDayType(
  id: string,
  name: string
): Promise<DayTypeRecord> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Enter a day type name.');
  }

  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('day_types')
    .update({ name: trimmed })
    .eq('id', id)
    .select('id, slug, name, is_system, sort_order, created_by, created_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('A day type with this name already exists.');
    }
    if (error.code === '42501') {
      throw new Error('You do not have permission to rename this day type.');
    }
    throw new Error(error.message || 'Failed to rename day type.');
  }

  if (!data) {
    throw new Error('Day type not found or permission denied.');
  }

  return data as DayTypeRecord;
}

export async function fetchDayTypeUsage(id: string): Promise<DayTypeUsage> {
  const supabase = await getSupabase();
  const [bookingsRes, specialDaysRes] = await Promise.all([
    supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('day_type_id', id),
    supabase
      .from('special_days')
      .select('date', { count: 'exact', head: true })
      .eq('day_type_id', id),
  ]);

  if (bookingsRes.error) {
    throw new Error(
      bookingsRes.error.message || 'Failed to check bookings using this day type.'
    );
  }
  if (specialDaysRes.error) {
    throw new Error(
      specialDaysRes.error.message ||
        'Failed to check special days using this day type.'
    );
  }

  return {
    bookings_count: bookingsRes.count ?? 0,
    special_days_count: specialDaysRes.count ?? 0,
  };
}

export async function deleteCustomDayType(
  id: string
): Promise<DeleteDayTypeResult> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('delete_custom_day_type', {
    p_day_type_id: id,
  });

  if (error) {
    if (error.code === '42501') {
      throw new Error('System day types cannot be deleted or permission denied.');
    }
    if (error.code === 'P0002') {
      throw new Error('Day type not found.');
    }
    throw new Error(error.message || 'Failed to delete day type.');
  }

  const raw = (data ?? {}) as Record<string, unknown>;
  return {
    deleted_id: String(raw.deleted_id ?? id),
    bookings_reset: Number(raw.bookings_reset) || 0,
    special_days_deleted: Number(raw.special_days_deleted) || 0,
  };
}

export async function fetchSpecialDays(): Promise<SpecialDayRecord[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('special_days')
    .select(
      `
      date,
      day_type_id,
      note,
      created_by,
      updated_at,
      day_type:day_types!special_days_day_type_id_fkey (
        id,
        slug,
        name,
        is_system,
        sort_order,
        created_by,
        created_at
      )
    `
    )
    .order('date', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Failed to load special days.');
  }

  return ((data ?? []) as unknown as RawSpecialDayRow[]).map(mapSpecialDayRow);
}

export async function upsertSpecialDaysRange(
  startDate: string,
  endDate: string,
  dayTypeId: string,
  note?: string
): Promise<SpecialDayRecord[]> {
  if (!dayTypeId) {
    throw new Error('Select a day type.');
  }

  const dates = expandIsoDateRange(startDate, endDate || startDate);
  const cleanNote = note?.trim() || null;
  const rows = dates.map((date) => ({
    date,
    day_type_id: dayTypeId,
    note: cleanNote,
  }));

  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('special_days')
    .upsert(rows, { onConflict: 'date' })
    .select(
      `
      date,
      day_type_id,
      note,
      created_by,
      updated_at,
      day_type:day_types!special_days_day_type_id_fkey (
        id,
        slug,
        name,
        is_system,
        sort_order,
        created_by,
        created_at
      )
    `
    );

  if (error) {
    throw new Error(error.message || 'Failed to save special day(s).');
  }

  return ((data ?? []) as unknown as RawSpecialDayRow[]).map(mapSpecialDayRow);
}

export async function deleteSpecialDay(date: string): Promise<void> {
  const supabase = await getSupabase();
  const { error } = await supabase.from('special_days').delete().eq('date', date);

  if (error) {
    throw new Error(error.message || 'Failed to delete special day.');
  }
}

export async function bulkUpdateBookings(
  input: BulkUpdateBookingsInput
): Promise<BulkUpdateBookingsResult> {
  if (input.bookingIds.length === 0) {
    throw new Error('Select at least one booking to update.');
  }
  if (input.dayTypeMode === 'set' && !input.dayTypeId) {
    throw new Error('Select a day type to apply.');
  }

  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('bulk_update_bookings', {
    p_booking_ids: input.bookingIds,
    p_day_type_mode: input.dayTypeMode,
    p_day_type_id:
      input.dayTypeMode === 'set' ? (input.dayTypeId ?? null) : null,
    p_save_special_days:
      input.dayTypeMode === 'set' ? Boolean(input.saveSpecialDays) : false,
    p_final_amount_medium: input.finalAmountMedium || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to apply bulk edit.');
  }

  const raw = (data ?? {}) as Record<string, unknown>;
  return {
    updated_count: Number(raw.updated_count) || 0,
    special_days_saved: Number(raw.special_days_saved) || 0,
  };
}
