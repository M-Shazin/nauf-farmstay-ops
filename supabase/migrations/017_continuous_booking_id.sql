-- 017_continuous_booking_id.sql
-- Switch booking IDs (public.bookings.booking_code) from per-year resetting
-- <yearly_seq>-<YY> codes to a single company-wide continuous sequence starting
-- from 1, formatted as <global_seq>/<YY> (e.g. 1200/26, followed by 1201/27).
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Single-row global booking sequence table
-- ============================================================================

create table if not exists public.booking_sequence (
  id smallint primary key default 1 check (id = 1),
  last_seq bigint not null default 0 check (last_seq >= 0),
  updated_at timestamptz not null default now()
);

alter table public.booking_sequence enable row level security;
revoke all on public.booking_sequence from public, anon, authenticated;

drop policy if exists "No direct access to booking_sequence" on public.booking_sequence;
create policy "No direct access to booking_sequence"
  on public.booking_sequence
  for all
  to authenticated
  using (false)
  with check (false);

-- ============================================================================
-- 2. Atomic BEFORE INSERT trigger function to assign <global_seq>/<YY>
-- ============================================================================

create or replace function public.assign_booking_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_year int;
  next_seq bigint;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required to create a booking';
  end if;

  target_year := extract(year from coalesce(new.check_in_date, current_date))::int;

  insert into public.booking_sequence (id, last_seq, updated_at)
  values (1, 1, now())
  on conflict (id)
  do update set
    last_seq = public.booking_sequence.last_seq + 1,
    updated_at = now()
  returning last_seq into next_seq;

  new.booking_code := next_seq::text || '/' || lpad((target_year % 100)::text, 2, '0');
  return new;
end;
$$;

-- Postgres executes trigger functions under the function owner without requiring
-- direct caller EXECUTE privilege; revoking closes the RPC endpoint.
revoke execute on function public.assign_booking_code() from public, anon, authenticated;

drop trigger if exists assign_bookings_code_before_insert on public.bookings;
create trigger assign_bookings_code_before_insert
  before insert on public.bookings
  for each row
  execute function public.assign_booking_code();

-- ============================================================================
-- 3. Renumber existing bookings continuously (collision-safe 2-pass) and sync
-- ============================================================================

do $$
declare
  v_total bigint;
begin
  create temp table _renumber_bookings on commit drop as
  select
    b.id,
    row_number() over (
      order by
        extract(year from b.check_in_date)::int asc,
        b.check_in_date asc,
        case
          when b.booking_code ~ '^[0-9]+[-/][0-9]{2}$'
            then (regexp_match(b.booking_code, '^([0-9]+)'))[1]::bigint
          else 9223372036854775807
        end asc,
        b.created_at asc,
        b.id asc
    ) as seq_num,
    lpad((extract(year from b.check_in_date)::int % 100)::text, 2, '0') as yy
  from public.bookings as b;

  select count(*) into v_total from _renumber_bookings;

  -- Pass 1: temporary unique values to avoid UNIQUE(booking_code) collisions
  update public.bookings as b
  set booking_code = '__renum_' || b.id::text;

  -- Pass 2: assign continuous <seq>/<YY> booking codes
  update public.bookings as b
  set booking_code = r.seq_num::text || '/' || r.yy
  from _renumber_bookings as r
  where b.id = r.id;

  -- Sync global counter to the highest assigned booking number
  insert into public.booking_sequence (id, last_seq, updated_at)
  values (1, coalesce(v_total, 0), now())
  on conflict (id)
  do update set
    last_seq = excluded.last_seq,
    updated_at = excluded.updated_at;
end;
$$;

-- ============================================================================
-- 4. Drop obsolete per-year sequence table
-- ============================================================================

drop table if exists public.booking_sequences;
