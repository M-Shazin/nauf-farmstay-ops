-- 007_property_blocks.sql
-- Adds public.property_blocks for maintenance/owner-use date blocking (single date or range,
-- default full stay-day 12:00 PM -> next-day 12:00 PM, or optional custom time window),
-- strict ops-staff RLS (booking_manager + ceo), and bidirectional overlap protection with bookings.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Property Blocks Table
-- ============================================================================

create table if not exists public.property_blocks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  is_full_day boolean not null default true,
  start_time time not null default time '12:00',
  end_time time not null default time '12:00',
  reason text not null default '',
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'property_blocks_valid_window'
      and conrelid = 'public.property_blocks'::regclass
  ) then
    alter table public.property_blocks
      add constraint property_blocks_valid_window
      check (
        (is_full_day and end_date >= start_date)
        or (not is_full_day and (start_date + start_time) < (end_date + end_time))
      );
  end if;
end $$;

create index if not exists property_blocks_property_dates_idx
  on public.property_blocks (property_id, start_date, end_date);

create index if not exists property_blocks_created_by_idx
  on public.property_blocks (created_by);

-- ============================================================================
-- 2. Row Level Security (RLS) & Privileges
-- ============================================================================

alter table public.property_blocks enable row level security;
revoke all on public.property_blocks from anon;
grant select, insert, update, delete on public.property_blocks to authenticated;

drop policy if exists "Ops staff can view property_blocks" on public.property_blocks;
create policy "Ops staff can view property_blocks"
  on public.property_blocks for select to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

drop policy if exists "Ops staff can insert property_blocks" on public.property_blocks;
create policy "Ops staff can insert property_blocks"
  on public.property_blocks for insert to authenticated
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

drop policy if exists "Ops staff can update property_blocks" on public.property_blocks;
create policy "Ops staff can update property_blocks"
  on public.property_blocks for update to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'))
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

drop policy if exists "Ops staff can delete property_blocks" on public.property_blocks;
create policy "Ops staff can delete property_blocks"
  on public.property_blocks for delete to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

-- ============================================================================
-- 3. Trigger on public.property_blocks: Prevent Overlap with Bookings & Blocks
-- ============================================================================

create or replace function public.prevent_property_block_conflicts()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  new_start timestamp;
  new_end timestamp;
  booking_conflict record;
  block_conflict record;
begin
  if new.is_full_day then
    if new.end_date < new.start_date then
      raise exception 'End date must be on or after start date.'
        using errcode = '22007';
    end if;
    new.start_time := time '12:00';
    new.end_time := time '12:00';
    new_start := new.start_date + time '12:00';
    new_end := (new.end_date + 1) + time '12:00';
  else
    new_start := new.start_date + new.start_time;
    new_end := new.end_date + new.end_time;
    if new_end <= new_start then
      raise exception 'Block end date and time must be after start date and time.'
        using errcode = '22007';
    end if;
  end if;

  -- Serialize concurrent writes for the same property across both bookings and blocks
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.property_id::text, 0)
  );

  -- 1. Reject if block overlaps any active booking
  select
    b.booking_code,
    b.check_in_date,
    b.check_in_time,
    b.check_out_date,
    b.check_out_time
  into booking_conflict
  from public.bookings as b
  where b.property_id = new.property_id
    and b.status <> 'cancelled'
    and (b.check_in_date + b.check_in_time) < new_end
    and new_start < (b.check_out_date + b.check_out_time)
  order by b.check_in_date asc, b.check_in_time asc
  limit 1;

  if found then
    raise exception
      'Cannot block dates: overlaps active booking #% (% % to % %).',
      booking_conflict.booking_code,
      booking_conflict.check_in_date,
      pg_catalog.to_char(booking_conflict.check_in_date + booking_conflict.check_in_time, 'FMHH12:MI AM'),
      booking_conflict.check_out_date,
      pg_catalog.to_char(booking_conflict.check_out_date + booking_conflict.check_out_time, 'FMHH12:MI AM')
      using errcode = '23P01';
  end if;

  -- 2. Reject if block overlaps an existing block on the same property
  select
    pb.start_date,
    pb.end_date,
    pb.reason
  into block_conflict
  from public.property_blocks as pb
  where pb.property_id = new.property_id
    and (new.id is null or pb.id <> new.id)
    and (
      case
        when pb.is_full_day then pb.start_date + time '12:00'
        else pb.start_date + pb.start_time
      end
    ) < new_end
    and new_start < (
      case
        when pb.is_full_day then (pb.end_date + 1) + time '12:00'
        else pb.end_date + pb.end_time
      end
    )
  order by pb.start_date asc
  limit 1;

  if found then
    raise exception
      'Selected dates overlap an existing block (% to %).',
      block_conflict.start_date,
      block_conflict.end_date
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

revoke execute on function public.prevent_property_block_conflicts() from public, anon;
grant execute on function public.prevent_property_block_conflicts() to authenticated;

drop trigger if exists a_prevent_property_block_conflicts on public.property_blocks;
create trigger a_prevent_property_block_conflicts
  before insert or update on public.property_blocks
  for each row
  execute function public.prevent_property_block_conflicts();

-- ============================================================================
-- 4. Update public.prevent_overlapping_bookings() to Also Enforce Property Blocks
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
  block_conflict record;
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

  -- Serialize concurrent writes for the same property across bookings and blocks
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.property_id::text, 0)
  );

  -- 1. Check active bookings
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

  -- 2. Check property blocks
  select
    pb.start_date,
    pb.end_date,
    pb.is_full_day,
    pb.start_time,
    pb.end_time,
    pb.reason
  into block_conflict
  from public.property_blocks as pb
  where pb.property_id = new.property_id
    and (
      case
        when pb.is_full_day then pb.start_date + time '12:00'
        else pb.start_date + pb.start_time
      end
    ) < new_end
    and new_start < (
      case
        when pb.is_full_day then (pb.end_date + 1) + time '12:00'
        else pb.end_date + pb.end_time
      end
    )
  order by pb.start_date asc
  limit 1;

  if found then
    raise exception
      'Selected dates are blocked for this property (% to %)%.',
      block_conflict.start_date,
      block_conflict.end_date,
      case
        when pg_catalog.length(trim(block_conflict.reason)) > 0
          then ' — ' || trim(block_conflict.reason)
        else ''
      end
      using errcode = '23P01';
  end if;

  return new;
end;
$$;
