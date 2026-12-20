-- 008_property_delete_handling.sql
-- Allows deleting properties safely from Farmstay Ops without breaking historical
-- bookings or owner transfers:
--   1. public.bookings.property_id -> nullable + ON DELETE SET NULL
--   2. public.owner_transfers.property_id -> nullable + ON DELETE SET NULL
--   3. public.prevent_overlapping_bookings() skips overlap checks when property_id IS NULL
-- Note: public.property_internal and public.property_blocks already use ON DELETE CASCADE.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. public.bookings: Allow NULL property_id & ON DELETE SET NULL
-- ============================================================================

alter table public.bookings
  alter column property_id drop not null;

alter table public.bookings
  drop constraint if exists bookings_property_id_fkey;

alter table public.bookings
  add constraint bookings_property_id_fkey
  foreign key (property_id)
  references public.properties (id)
  on delete set null;

-- ============================================================================
-- 2. public.owner_transfers: Allow NULL property_id & ON DELETE SET NULL
-- ============================================================================

alter table public.owner_transfers
  alter column property_id drop not null;

alter table public.owner_transfers
  drop constraint if exists owner_transfers_property_id_fkey;

alter table public.owner_transfers
  add constraint owner_transfers_property_id_fkey
  foreign key (property_id)
  references public.properties (id)
  on delete set null;

-- ============================================================================
-- 3. Update public.prevent_overlapping_bookings() to handle NULL property_id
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
  -- Cancelled bookings or bookings whose property was deleted never block availability
  if new.status = 'cancelled' or new.property_id is null then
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
