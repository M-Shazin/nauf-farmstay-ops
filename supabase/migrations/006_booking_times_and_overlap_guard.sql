-- 006_booking_times_and_overlap_guard.sql
-- Adds check_in_time and check_out_time to public.bookings and enforces
-- strict non-overlapping active bookings (status <> 'cancelled') per property.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Add Check-in / Check-out Time Columns
-- ============================================================================

alter table public.bookings
  add column if not exists check_in_time time not null default time '15:00',
  add column if not exists check_out_time time not null default time '12:00';

-- Backfill any existing Half-Day (0.5) rows so check_out_time > check_in_time on the same day
update public.bookings
set
  check_in_time = time '15:00',
  check_out_time = time '23:00'
where num_days = 0.5
  and (check_in_date + check_in_time) >= (check_out_date + check_out_time);

-- ============================================================================
-- 2. Valid Time Window Constraint (Idempotent)
-- ============================================================================

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'bookings_valid_time_window'
      and conrelid = 'public.bookings'::regclass
  ) then
    alter table public.bookings
      add constraint bookings_valid_time_window
      check ((check_in_date + check_in_time) < (check_out_date + check_out_time));
  end if;
end $$;

-- ============================================================================
-- 3. Partial Index for Active Property Bookings
-- ============================================================================

create index if not exists bookings_active_property_dates_idx
  on public.bookings (property_id, check_in_date, check_out_date)
  where status <> 'cancelled';

-- ============================================================================
-- 4. Race-Safe Overlap Prevention Trigger (SECURITY INVOKER)
-- ============================================================================

create or replace function public.prevent_overlapping_bookings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  new_start timestamp;
  new_end timestamp;
  conflict_row record;
begin
  -- Cancelled bookings never block availability
  if new.status = 'cancelled' then
    return new;
  end if;

  -- On UPDATE, skip overlap check only if property, schedule, and active state did not change
  if tg_op = 'UPDATE'
     and old.status <> 'cancelled'
     and new.property_id = old.property_id
     and new.check_in_date = old.check_in_date
     and new.check_out_date = old.check_out_date
     and new.check_in_time = old.check_in_time
     and new.check_out_time = old.check_out_time
     and new.status = old.status then
    return new;
  end if;

  new_start := new.check_in_date + new.check_in_time;
  new_end := new.check_out_date + new.check_out_time;

  if new_end <= new_start then
    raise exception 'Check-out date and time must be after check-in date and time.'
      using errcode = '22007';
  end if;

  -- Serialize concurrent writes for the same property until transaction commits
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.property_id::text, 0)
  );

  select
    b.booking_code,
    b.check_in_date,
    b.check_in_time,
    b.check_out_date,
    b.check_out_time
  into conflict_row
  from public.bookings as b
  where b.property_id = new.property_id
    and b.status <> 'cancelled'
    and (new.id is null or b.id <> new.id)
    and (b.check_in_date + b.check_in_time) < new_end
    and new_start < (b.check_out_date + b.check_out_time)
  order by b.check_in_date asc, b.check_in_time asc
  limit 1;

  if found then
    raise exception
      'Selected dates overlap with booking #% (% % to % %).',
      conflict_row.booking_code,
      conflict_row.check_in_date,
      pg_catalog.to_char(conflict_row.check_in_date + conflict_row.check_in_time, 'FMHH12:MI AM'),
      conflict_row.check_out_date,
      pg_catalog.to_char(conflict_row.check_out_date + conflict_row.check_out_time, 'FMHH12:MI AM')
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

revoke execute on function public.prevent_overlapping_bookings() from public, anon;
grant execute on function public.prevent_overlapping_bookings() to authenticated;

drop trigger if exists a_prevent_overlapping_bookings on public.bookings;
create trigger a_prevent_overlapping_bookings
  before insert or update on public.bookings
  for each row
  execute function public.prevent_overlapping_bookings();
