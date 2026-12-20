-- 002_bookings_schema.sql
-- Phase 2: Core Bookings, Customers, Payments, Atomic Yearly Sequences,
-- Property Internal Metadata, Owner Payouts, and Strict Role-Based RLS.
-- Note: Does NOT alter or modify the shared public.properties table.

-- ============================================================================
-- 1. Role Helper Functions (SECURITY DEFINER to avoid RLS recursion)
-- ============================================================================

create or replace function public.get_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.profiles
  where id = (select auth.uid())
  limit 1;
$$;

create or replace function public.is_ceo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'ceo'
  );
$$;

revoke execute on function public.get_user_role() from public, anon;
grant execute on function public.get_user_role() to authenticated;

revoke execute on function public.is_ceo() from public, anon;
grant execute on function public.is_ceo() to authenticated;

-- Allow authenticated operations staff to read staff names for payment/booking attribution
drop policy if exists "Authenticated users can read own profile" on public.profiles;
create policy "Operations staff can read profiles"
  on public.profiles
  for select
  to authenticated
  using (
    (select auth.uid()) = id
    or (select public.get_user_role()) in ('booking_manager', 'ceo')
  );

-- ============================================================================
-- 2. Shared updated_at Trigger Function
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================
-- 3. Tables
-- ============================================================================

-- CEO-only internal property metadata (does not modify public.properties)
create table if not exists public.property_internal (
  property_id uuid primary key references public.properties (id) on delete cascade,
  property_code text not null default '',
  owner_name text not null default '',
  owner_phone text not null default '',
  updated_at timestamptz not null default now()
);

create trigger set_property_internal_updated_at
  before update on public.property_internal
  for each row
  execute function public.set_updated_at();

-- Customers / repeat guests
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  guest_name text not null,
  phone text not null unique,
  company_name text,
  google_contact_resource_name text,
  created_at timestamptz not null default now()
);

create index if not exists customers_guest_name_idx on public.customers (guest_name);

-- Atomic yearly booking number sequences
create table if not exists public.booking_sequences (
  booking_year int primary key,
  last_seq int not null default 0
);

-- Bookings
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text unique not null,
  customer_id uuid not null references public.customers (id) on delete restrict,
  property_id uuid not null references public.properties (id) on delete restrict,
  check_in_date date not null,
  num_days numeric(4,1) not null check (num_days = 0.5 or num_days >= 1),
  check_out_date date not null,
  num_persons int not null check (num_persons >= 1),
  customer_amount numeric(12,2) not null check (customer_amount >= 0),
  final_amount_medium text not null,
  status text not null default 'confirmed' check (status in ('pending', 'confirmed', 'cancelled')),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bookings_customer_id_idx on public.bookings (customer_id);
create index if not exists bookings_property_id_idx on public.bookings (property_id);
create index if not exists bookings_created_by_idx on public.bookings (created_by);
create index if not exists bookings_check_in_date_idx on public.bookings (check_in_date desc);

create trigger set_bookings_updated_at
  before update on public.bookings
  for each row
  execute function public.set_updated_at();

-- Atomic BEFORE INSERT trigger to assign <seq>-<YY> booking_code
create or replace function public.assign_booking_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_year int;
  next_seq int;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required to create a booking';
  end if;

  target_year := extract(year from coalesce(new.check_in_date, current_date))::int;

  insert into public.booking_sequences (booking_year, last_seq)
  values (target_year, 1)
  on conflict (booking_year)
  do update set last_seq = public.booking_sequences.last_seq + 1
  returning last_seq into next_seq;

  new.booking_code := next_seq::text || '-' || lpad((target_year % 100)::text, 2, '0');
  return new;
end;
$$;

revoke execute on function public.assign_booking_code() from public, anon;
grant execute on function public.assign_booking_code() to authenticated;

create trigger assign_bookings_code_before_insert
  before insert on public.bookings
  for each row
  execute function public.assign_booking_code();

-- Payments
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_type text not null check (payment_type in ('advance', 'normal')),
  payment_medium text not null check (payment_medium in ('cash', 'bank_transfer')),
  bank_account text,
  paid_at timestamptz not null default now(),
  recorded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  constraint payments_bank_account_required check (
    (payment_medium = 'cash' and bank_account is null)
    or (payment_medium = 'bank_transfer' and bank_account is not null and length(trim(bank_account)) > 0)
  )
);

create index if not exists payments_booking_id_idx on public.payments (booking_id);
create index if not exists payments_recorded_by_idx on public.payments (recorded_by);

-- CEO-only Owner Payouts
create table if not exists public.owner_payouts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  owner_amount numeric(12,2) not null check (owner_amount >= 0),
  payout_status text not null default 'pending' check (payout_status in ('pending', 'paid')),
  notes text,
  updated_at timestamptz not null default now()
);

create trigger set_owner_payouts_updated_at
  before update on public.owner_payouts
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 4. Row Level Security (RLS) & Privileges
-- ============================================================================

-- booking_sequences: internal only (accessed exclusively by assign_booking_code trigger)
alter table public.booking_sequences enable row level security;
revoke all on public.booking_sequences from anon, authenticated;

-- customers
alter table public.customers enable row level security;
revoke all on public.customers from anon;
grant select, insert, update, delete on public.customers to authenticated;

create policy "Ops staff can view customers"
  on public.customers for select to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can insert customers"
  on public.customers for insert to authenticated
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can update customers"
  on public.customers for update to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'))
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Only CEO can delete customers"
  on public.customers for delete to authenticated
  using ((select public.is_ceo()));

-- bookings
alter table public.bookings enable row level security;
revoke all on public.bookings from anon;
grant select, insert, update, delete on public.bookings to authenticated;

create policy "Ops staff can view bookings"
  on public.bookings for select to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can insert bookings"
  on public.bookings for insert to authenticated
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can update bookings"
  on public.bookings for update to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'))
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Only CEO can delete bookings"
  on public.bookings for delete to authenticated
  using ((select public.is_ceo()));

-- payments
alter table public.payments enable row level security;
revoke all on public.payments from anon;
grant select, insert, update, delete on public.payments to authenticated;

create policy "Ops staff can view payments"
  on public.payments for select to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can insert payments"
  on public.payments for insert to authenticated
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Ops staff can update payments"
  on public.payments for update to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'))
  with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));

create policy "Only CEO can delete payments"
  on public.payments for delete to authenticated
  using ((select public.is_ceo()));

-- owner_payouts (CEO strictly only)
alter table public.owner_payouts enable row level security;
revoke all on public.owner_payouts from anon;
grant select, insert, update, delete on public.owner_payouts to authenticated;

create policy "Only CEO can access owner_payouts"
  on public.owner_payouts for all to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));

-- property_internal (CEO strictly only)
alter table public.property_internal enable row level security;
revoke all on public.property_internal from anon;
grant select, insert, update, delete on public.property_internal to authenticated;

create policy "Only CEO can access property_internal"
  on public.property_internal for all to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));
