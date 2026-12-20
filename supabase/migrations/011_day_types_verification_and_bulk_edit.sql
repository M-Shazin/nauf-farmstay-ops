-- 011_day_types_verification_and_bulk_edit.sql
-- Phases 5 & 6: Day Types, Special Days Calendar, Booking Verification,
-- Auto Day-Type Resolution Triggers, and Atomic Bulk Edit RPC.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Day Types Table & Seed Data
-- ============================================================================

create table if not exists public.day_types (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  name text not null check (length(trim(name)) > 0),
  is_system boolean not null default false,
  sort_order int not null default 100,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create unique index if not exists day_types_name_lower_idx
  on public.day_types (lower(trim(name)));

create index if not exists day_types_created_by_idx
  on public.day_types (created_by);

insert into public.day_types (slug, name, is_system, sort_order)
values
  ('working_day', 'Working Day', true, 10),
  ('holiday', 'Holiday', true, 20),
  ('eid_al_fitr', 'Eid al-Fitr', false, 30),
  ('eid_al_adha', 'Eid al-Adha', false, 40),
  ('national_holiday', 'National Holiday', false, 50)
on conflict (slug) do nothing;

create or replace function public.protect_system_day_types()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_system then
      raise exception 'System day types cannot be deleted.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.is_system and (
      new.slug is distinct from old.slug
      or new.name is distinct from old.name
      or new.is_system is distinct from old.is_system
    ) then
      raise exception 'System day types cannot be modified.'
        using errcode = '42501';
    end if;

    if not old.is_system and new.is_system then
      raise exception 'Custom day types cannot be promoted to system day types.'
        using errcode = '42501';
    end if;

    return new;
  end if;

  return coalesce(new, old);
end;
$$;

revoke execute on function public.protect_system_day_types() from public, anon;
grant execute on function public.protect_system_day_types() to authenticated;

create or replace trigger protect_system_day_types
  before update or delete on public.day_types
  for each row
  execute function public.protect_system_day_types();

alter table public.day_types enable row level security;
revoke all on public.day_types from public, anon;
grant select, insert, update, delete on public.day_types to authenticated;

create policy "Ops staff can view day_types"
  on public.day_types for select to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can insert custom day_types"
  on public.day_types for insert to authenticated
  with check (
    (select public.get_user_role()) in ('booking_manager', 'ceo')
    and is_system = false
  );

create policy "CEO can update custom day_types"
  on public.day_types for update to authenticated
  using (
    (select public.is_ceo())
    and is_system = false
  )
  with check (
    (select public.is_ceo())
    and is_system = false
  );

create policy "CEO can delete custom day_types"
  on public.day_types for delete to authenticated
  using (
    (select public.is_ceo())
    and is_system = false
  );

-- ============================================================================
-- 2. Special Days Calendar Table
-- ============================================================================

create table if not exists public.special_days (
  date date primary key,
  day_type_id uuid not null references public.day_types (id) on delete restrict,
  note text,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

create index if not exists special_days_day_type_id_idx
  on public.special_days (day_type_id);

create index if not exists special_days_created_by_idx
  on public.special_days (created_by);

create or replace trigger set_special_days_updated_at
  before update on public.special_days
  for each row
  execute function public.set_updated_at();

alter table public.special_days enable row level security;
revoke all on public.special_days from public, anon;
grant select, insert, update, delete on public.special_days to authenticated;

create policy "Ops staff can view special_days"
  on public.special_days for select to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can insert special_days"
  on public.special_days for insert to authenticated
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can update special_days"
  on public.special_days for update to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'))
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can delete special_days"
  on public.special_days for delete to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

-- ============================================================================
-- 3. Extend public.bookings with Day Type & Verification Columns
-- ============================================================================

alter table public.bookings
  add column if not exists day_type_id uuid references public.day_types (id) on delete restrict,
  add column if not exists day_type_manual boolean not null default false,
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles (id) on delete set null;

create index if not exists bookings_day_type_id_idx
  on public.bookings (day_type_id);

create index if not exists bookings_verified_by_idx
  on public.bookings (verified_by);

-- ============================================================================
-- 4. Automatic Day-Type Resolution & Triggers
-- ============================================================================

create or replace function public.resolve_auto_day_type_id(p_check_in_date date)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day_type_id uuid;
  v_dow int;
begin
  select sd.day_type_id
  into v_day_type_id
  from public.special_days as sd
  where sd.date = p_check_in_date
  limit 1;

  if v_day_type_id is not null then
    return v_day_type_id;
  end if;

  -- UAE Weekend: Friday (5) and Saturday (6) -> Holiday; Sunday (0)..Thursday (4) -> Working Day
  v_dow := extract(dow from p_check_in_date)::int;

  if v_dow in (5, 6) then
    select dt.id
    into v_day_type_id
    from public.day_types as dt
    where dt.slug = 'holiday'
    limit 1;
  else
    select dt.id
    into v_day_type_id
    from public.day_types as dt
    where dt.slug = 'working_day'
    limit 1;
  end if;

  if v_day_type_id is null then
    raise exception 'System day types (working_day / holiday) are missing.'
      using errcode = 'P0002';
  end if;

  return v_day_type_id;
end;
$$;

revoke execute on function public.resolve_auto_day_type_id(date) from public, anon;
grant execute on function public.resolve_auto_day_type_id(date) to authenticated;

create or replace function public.sync_booking_day_type_and_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.day_type_manual, false) = true and new.day_type_id is not null then
    new.day_type_manual := true;
  else
    new.day_type_manual := false;
    new.day_type_id := public.resolve_auto_day_type_id(new.check_in_date);
  end if;

  new.is_verified := coalesce(new.is_verified, false);

  if tg_op = 'INSERT' then
    if new.is_verified then
      new.verified_at := coalesce(new.verified_at, now());
      new.verified_by := coalesce(new.verified_by, (select auth.uid()));
    else
      new.verified_at := null;
      new.verified_by := null;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.is_verified and not coalesce(old.is_verified, false) then
      new.verified_at := now();
      new.verified_by := (select auth.uid());
    elsif not new.is_verified then
      new.verified_at := null;
      new.verified_by := null;
    else
      new.verified_at := old.verified_at;
      new.verified_by := old.verified_by;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.sync_booking_day_type_and_verification() from public, anon;
grant execute on function public.sync_booking_day_type_and_verification() to authenticated;

create or replace trigger sync_booking_day_type_and_verification
  before insert or update on public.bookings
  for each row
  execute function public.sync_booking_day_type_and_verification();

create or replace function public.sync_bookings_on_special_day_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.date is distinct from old.date then
    update public.bookings
    set day_type_id = public.resolve_auto_day_type_id(check_in_date)
    where check_in_date in (old.date, new.date)
      and day_type_manual = false;
  else
    update public.bookings
    set day_type_id = public.resolve_auto_day_type_id(check_in_date)
    where check_in_date = coalesce(new.date, old.date)
      and day_type_manual = false;
  end if;

  return coalesce(new, old);
end;
$$;

revoke execute on function public.sync_bookings_on_special_day_change() from public, anon;
grant execute on function public.sync_bookings_on_special_day_change() to authenticated;

create or replace trigger sync_bookings_on_special_day_change
  after insert or update or delete on public.special_days
  for each row
  execute function public.sync_bookings_on_special_day_change();

-- ============================================================================
-- 5. Backfill Existing Bookings & Enforce NOT NULL on day_type_id
-- ============================================================================

update public.bookings
set
  day_type_manual = false,
  day_type_id = public.resolve_auto_day_type_id(check_in_date)
where day_type_id is null;

alter table public.bookings
  alter column day_type_id set not null;

-- ============================================================================
-- 6. Atomic Bulk Edit RPC
-- ============================================================================

create or replace function public.bulk_update_bookings(
  p_booking_ids uuid[],
  p_day_type_mode text default 'unchanged',
  p_day_type_id uuid default null,
  p_save_special_days boolean default false,
  p_final_amount_medium text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_role text;
  v_medium text;
  v_updated_count int := 0;
  v_special_days_saved int := 0;
begin
  v_uid := (select auth.uid());
  v_role := (select public.get_user_role());

  if v_uid is null or coalesce(v_role, '') not in ('booking_manager', 'ceo') then
    raise exception 'Unauthorized.'
      using errcode = '42501';
  end if;

  if p_booking_ids is null or coalesce(array_length(p_booking_ids, 1), 0) = 0 then
    raise exception 'At least one booking must be selected.'
      using errcode = '22023';
  end if;

  if p_day_type_mode is null or p_day_type_mode not in ('unchanged', 'set', 'reset_auto') then
    raise exception 'Invalid day type mode: %.', p_day_type_mode
      using errcode = '22023';
  end if;

  if p_day_type_mode = 'set' then
    if p_day_type_id is null or not exists (
      select 1
      from public.day_types as dt
      where dt.id = p_day_type_id
    ) then
      raise exception 'Selected day type does not exist.'
        using errcode = '22023';
    end if;
  end if;

  v_medium := nullif(trim(coalesce(p_final_amount_medium, '')), '');

  if p_day_type_mode = 'set' and coalesce(p_save_special_days, false) then
    with target_dates as (
      select distinct b.check_in_date
      from public.bookings as b
      where b.id = any(p_booking_ids)
    ),
    upserted as (
      insert into public.special_days (date, day_type_id, created_by)
      select td.check_in_date, p_day_type_id, v_uid
      from target_dates as td
      on conflict (date) do update
      set
        day_type_id = excluded.day_type_id,
        created_by = excluded.created_by,
        updated_at = now()
      returning 1
    )
    select count(*)::int into v_special_days_saved from upserted;
  end if;

  update public.bookings as b
  set
    day_type_manual = case
      when p_day_type_mode = 'set' then true
      when p_day_type_mode = 'reset_auto' then false
      else b.day_type_manual
    end,
    day_type_id = case
      when p_day_type_mode = 'set' then p_day_type_id
      when p_day_type_mode = 'reset_auto' then public.resolve_auto_day_type_id(b.check_in_date)
      else b.day_type_id
    end,
    final_amount_medium = coalesce(v_medium, b.final_amount_medium)
  where b.id = any(p_booking_ids);

  get diagnostics v_updated_count = row_count;

  return jsonb_build_object(
    'updated_count', v_updated_count,
    'special_days_saved', v_special_days_saved
  );
end;
$$;

revoke execute on function public.bulk_update_bookings(uuid[], text, uuid, boolean, text) from public, anon;
grant execute on function public.bulk_update_bookings(uuid[], text, uuid, boolean, text) to authenticated;
