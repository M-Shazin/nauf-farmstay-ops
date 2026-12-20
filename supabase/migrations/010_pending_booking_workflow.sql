-- 010_pending_booking_workflow.sql
-- Pending booking workflow:
--   1. Default public.bookings.status to 'pending' (no advance paid yet).
--   2. Automatically promote a 'pending' booking to 'confirmed' when a payment is logged.
--   3. Avoid redundant overlap re-checks when toggling between 'pending' and 'confirmed'
--      without changing property or schedule.
--   4. Convert existing upcoming confirmed bookings with zero logged payments to 'pending'.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Default new bookings to 'pending'
-- ============================================================================

alter table public.bookings
  alter column status set default 'pending';

-- ============================================================================
-- 2. Allow 'pending' <-> 'confirmed' status updates without redundant overlap lock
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

  -- On UPDATE, skip overlap check if the booking remained active and property/schedule did not change
  if tg_op = 'UPDATE'
     and old.status <> 'cancelled'
     and new.status <> 'cancelled'
     and new.property_id = old.property_id
     and new.check_in_date = old.check_in_date
     and new.check_out_date = old.check_out_date
     and new.check_in_time = old.check_in_time
     and new.check_out_time = old.check_out_time then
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

-- ============================================================================
-- 3. Auto-confirm pending bookings when a payment is logged
-- ============================================================================

create or replace function public.auto_confirm_booking_on_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.bookings
  set status = 'confirmed'
  where id = new.booking_id
    and status = 'pending';

  return new;
end;
$$;

revoke execute on function public.auto_confirm_booking_on_payment() from public, anon;
grant execute on function public.auto_confirm_booking_on_payment() to authenticated;

create or replace trigger confirm_pending_booking_after_payment
  after insert on public.payments
  for each row
  execute function public.auto_confirm_booking_on_payment();

-- ============================================================================
-- 4. Backfill existing upcoming confirmed bookings with zero payments -> 'pending'
-- ============================================================================

update public.bookings as b
set status = 'pending'
where b.status = 'confirmed'
  and b.check_in_date >= current_date
  and not exists (
    select 1
    from public.payments as p
    where p.booking_id = b.id
  );
