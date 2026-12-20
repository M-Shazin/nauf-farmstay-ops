-- 009_booking_extra_expenses.sql
-- Adds optional extra expense amount and description fields to public.bookings.
-- Note: Does NOT alter or modify the shared public.properties table.

alter table public.bookings
  add column if not exists extra_expense numeric(12,2) not null default 0
    check (extra_expense >= 0),
  add column if not exists extra_expense_description text;
