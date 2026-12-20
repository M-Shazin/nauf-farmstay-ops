-- 001_profiles.sql
-- Internal Farmstay Operations PWA user profiles and role-based access control.
-- Note: Does NOT modify the shared public.properties table.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  role text not null check (role in ('booking_manager', 'ceo')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Ensure anonymous callers cannot access internal operations profiles,
-- while authenticated users can query only their own row via RLS.
revoke all on public.profiles from anon;
grant select on public.profiles to authenticated;

create policy "Authenticated users can read own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);
