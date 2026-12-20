-- 004_property_codes.sql
-- Phase 4: Google Contacts integration reads property codes uniformly from
-- public.properties.property_code (single source of truth; public.properties is never modified).
-- Keeps property_internal.property_code valid for 1–4 uppercase letters/digits (e.g. C, BWY, MAL1)
-- or empty string so the legacy column stays consistent if ever used.

alter table public.property_internal
  drop constraint if exists property_internal_property_code_format;

alter table public.property_internal
  add constraint property_internal_property_code_format
  check (property_code ~ '^[A-Z0-9]{0,4}$');

create unique index if not exists property_internal_property_code_unique_idx
  on public.property_internal (property_code)
  where property_code <> '';
