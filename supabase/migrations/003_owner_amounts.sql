-- 003_owner_amounts.sql
-- Phase 3: CEO-Only Owner Amounts, Owners Directory, Owner Transfers,
-- Transfer-Booking Junction Table, and Strict CEO-Only RLS.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Owners Directory
-- ============================================================================

create table if not exists public.owners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists owners_name_idx on public.owners (name);

-- ============================================================================
-- 2. Link property_internal to owners (multiple properties can share an owner)
-- ============================================================================

alter table public.property_internal
  add column if not exists owner_id uuid references public.owners (id) on delete set null;

create index if not exists property_internal_owner_id_idx
  on public.property_internal (owner_id);

-- ============================================================================
-- 3. Ensure owner_payouts matches Phase 3 requirements
-- ============================================================================

create table if not exists public.owner_payouts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  owner_amount numeric(12,2) not null check (owner_amount >= 0),
  payout_status text not null default 'pending' check (payout_status in ('pending', 'paid')),
  notes text,
  updated_at timestamptz not null default now()
);

alter table public.owner_payouts
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists set_owner_payouts_updated_at on public.owner_payouts;
create trigger set_owner_payouts_updated_at
  before update on public.owner_payouts
  for each row
  execute function public.set_updated_at();

-- ============================================================================
-- 4. Owner Transfers & Transfer-Booking Junction Table
-- ============================================================================

create table if not exists public.owner_transfers (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete restrict,
  owner_id uuid references public.owners (id) on delete set null,
  amount_transferred numeric(12,2) not null check (amount_transferred > 0),
  notes text,
  created_at timestamptz not null default now(),
  recorded_by uuid references public.profiles (id) on delete set null default auth.uid()
);

create index if not exists owner_transfers_property_id_created_at_idx
  on public.owner_transfers (property_id, created_at desc);

create index if not exists owner_transfers_owner_id_idx
  on public.owner_transfers (owner_id);

create index if not exists owner_transfers_recorded_by_idx
  on public.owner_transfers (recorded_by);

create table if not exists public.owner_transfer_bookings (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.owner_transfers (id) on delete cascade,
  booking_id uuid not null unique references public.bookings (id) on delete cascade
);

create index if not exists owner_transfer_bookings_transfer_id_idx
  on public.owner_transfer_bookings (transfer_id);

-- ============================================================================
-- 5. Strict CEO-Only Row Level Security (RLS) & Privileges
-- Booking Managers and anonymous callers must have zero access.
-- ============================================================================

-- owners
alter table public.owners enable row level security;
revoke all on public.owners from public, anon;
grant select, insert, update, delete on public.owners to authenticated;

drop policy if exists "CEO can select owners" on public.owners;
drop policy if exists "CEO can insert owners" on public.owners;
drop policy if exists "CEO can update owners" on public.owners;
drop policy if exists "CEO can delete owners" on public.owners;

create policy "CEO can select owners"
  on public.owners for select to authenticated
  using ((select public.is_ceo()));

create policy "CEO can insert owners"
  on public.owners for insert to authenticated
  with check ((select public.is_ceo()));

create policy "CEO can update owners"
  on public.owners for update to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));

create policy "CEO can delete owners"
  on public.owners for delete to authenticated
  using ((select public.is_ceo()));

-- property_internal
alter table public.property_internal enable row level security;
revoke all on public.property_internal from public, anon;
grant select, insert, update, delete on public.property_internal to authenticated;

drop policy if exists "Only CEO can access property_internal" on public.property_internal;
drop policy if exists "CEO can select property_internal" on public.property_internal;
drop policy if exists "CEO can insert property_internal" on public.property_internal;
drop policy if exists "CEO can update property_internal" on public.property_internal;
drop policy if exists "CEO can delete property_internal" on public.property_internal;

create policy "CEO can select property_internal"
  on public.property_internal for select to authenticated
  using ((select public.is_ceo()));

create policy "CEO can insert property_internal"
  on public.property_internal for insert to authenticated
  with check ((select public.is_ceo()));

create policy "CEO can update property_internal"
  on public.property_internal for update to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));

create policy "CEO can delete property_internal"
  on public.property_internal for delete to authenticated
  using ((select public.is_ceo()));

-- owner_payouts
alter table public.owner_payouts enable row level security;
revoke all on public.owner_payouts from public, anon;
grant select, insert, update, delete on public.owner_payouts to authenticated;

drop policy if exists "Only CEO can access owner_payouts" on public.owner_payouts;
drop policy if exists "CEO can select owner_payouts" on public.owner_payouts;
drop policy if exists "CEO can insert owner_payouts" on public.owner_payouts;
drop policy if exists "CEO can update owner_payouts" on public.owner_payouts;
drop policy if exists "CEO can delete owner_payouts" on public.owner_payouts;

create policy "CEO can select owner_payouts"
  on public.owner_payouts for select to authenticated
  using ((select public.is_ceo()));

create policy "CEO can insert owner_payouts"
  on public.owner_payouts for insert to authenticated
  with check ((select public.is_ceo()));

create policy "CEO can update owner_payouts"
  on public.owner_payouts for update to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));

create policy "CEO can delete owner_payouts"
  on public.owner_payouts for delete to authenticated
  using ((select public.is_ceo()));

-- owner_transfers
alter table public.owner_transfers enable row level security;
revoke all on public.owner_transfers from public, anon;
grant select, insert, update, delete on public.owner_transfers to authenticated;

drop policy if exists "CEO can select owner_transfers" on public.owner_transfers;
drop policy if exists "CEO can insert owner_transfers" on public.owner_transfers;
drop policy if exists "CEO can update owner_transfers" on public.owner_transfers;
drop policy if exists "CEO can delete owner_transfers" on public.owner_transfers;

create policy "CEO can select owner_transfers"
  on public.owner_transfers for select to authenticated
  using ((select public.is_ceo()));

create policy "CEO can insert owner_transfers"
  on public.owner_transfers for insert to authenticated
  with check ((select public.is_ceo()));

create policy "CEO can update owner_transfers"
  on public.owner_transfers for update to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));

create policy "CEO can delete owner_transfers"
  on public.owner_transfers for delete to authenticated
  using ((select public.is_ceo()));

-- owner_transfer_bookings
alter table public.owner_transfer_bookings enable row level security;
revoke all on public.owner_transfer_bookings from public, anon;
grant select, insert, update, delete on public.owner_transfer_bookings to authenticated;

drop policy if exists "CEO can select owner_transfer_bookings" on public.owner_transfer_bookings;
drop policy if exists "CEO can insert owner_transfer_bookings" on public.owner_transfer_bookings;
drop policy if exists "CEO can update owner_transfer_bookings" on public.owner_transfer_bookings;
drop policy if exists "CEO can delete owner_transfer_bookings" on public.owner_transfer_bookings;

create policy "CEO can select owner_transfer_bookings"
  on public.owner_transfer_bookings for select to authenticated
  using ((select public.is_ceo()));

create policy "CEO can insert owner_transfer_bookings"
  on public.owner_transfer_bookings for insert to authenticated
  with check ((select public.is_ceo()));

create policy "CEO can update owner_transfer_bookings"
  on public.owner_transfer_bookings for update to authenticated
  using ((select public.is_ceo()))
  with check ((select public.is_ceo()));

create policy "CEO can delete owner_transfer_bookings"
  on public.owner_transfer_bookings for delete to authenticated
  using ((select public.is_ceo()));
