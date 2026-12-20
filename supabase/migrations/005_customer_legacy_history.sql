-- 005_customer_legacy_history.sql
-- Phase 4.1: Preserve pre-app Google Contact history on customers so syncing
-- new app bookings never loses prior manually recorded bookings.
-- Existing RLS policies on public.customers (booking_manager + ceo) apply automatically.
-- Does NOT alter, drop, rename, or modify public.properties.

alter table public.customers
  add column if not exists legacy_google_contact_name text,
  add column if not exists legacy_property_codes text not null default '',
  add column if not exists legacy_check_in_dates text not null default '',
  add column if not exists legacy_snapshot_captured boolean not null default false;
