# Farmstay Operations PWA — Progress Summary

## Phase 1 — Foundation, PWA, Auth & Role-Based Shell
- **Project Scaffold:** React + Vite + TypeScript + Tailwind CSS v4 (`package.json`, `vite.config.ts`, `tsconfig*.json`, `.gitignore` ignoring `*.local`).
- **PWA & Design System:**
  - `public/manifest.json` (`"display": "standalone"`, `#07503f` theme color, `#f1efdf` background).
  - `index.html` with `noindex, nofollow`, `viewport-fit=cover`, safe-area/standalone meta tags, and `Cormorant Garamond` + `Inter` fonts.
  - `src/theme.css` implementing the Arva Editorial Ops palette, `tabular-nums`, flat zero-shadow / zero-glassmorphism rules, and `@layer components` for Tailwind v4 compatibility.
- **Database & Auth (`001_profiles.sql`):**
  - `public.profiles` table (`id` → `auth.users`, `full_name`, `role` in `'booking_manager' | 'ceo'`, `created_at`) with Row Level Security enabled.
  - Provisioned three team accounts: Nowfal (`ceo`), Muhsina (`booking_manager`), and Liyana (`booking_manager`).
  - `src/lib/supabase.ts` & `src/lib/auth.tsx` (fail-closed profile loading, no loading-state error flash).
- **App Shell & Screens:**
  - `src/pages/LoginPage.tsx` (email + password only, no public signup).
  - `src/components/AppShell.tsx` & `src/components/BottomNav.tsx` (fixed mobile bottom nav: `Bookings` + `Profile` for `booking_manager`; `Bookings` + `Owner Amounts` + `Profile` for `ceo`).
  - `src/pages/ProfilePage.tsx` with role badge and Sign Out.

## Phase 2 — Core Bookings, Customers & Payments
- **Database Schema (`002_bookings_schema.sql`):**
  - `SECURITY DEFINER` helpers `public.get_user_role()` and `public.is_ceo()`.
  - Tables: `property_internal`, `customers`, `booking_sequences`, `bookings` (with atomic `BEFORE INSERT` trigger `assign_booking_code()` generating `<seq>-<YY>` IDs), `payments`, and `owner_payouts`.
  - Strict RLS policies (`booking_manager` + `ceo` for `customers`/`bookings`/`payments` read/write; `ceo`-only deletes; `ceo`-only access to `owner_payouts` and `property_internal`). Shared `public.properties` table left untouched.
- **Bookings UI:**
  - `src/lib/constants.ts`, `src/lib/format.ts`, `src/lib/bookings.ts`, `src/types/bookings.ts`.
  - `src/pages/BookingsPage.tsx`, `src/components/BookingCard.tsx`, `src/components/BookingFilterSheet.tsx`, and `src/lib/bookingFilters.ts` (search by ID/guest/phone/property, quick filter pills `All`, `Pending Balance`, `Fully Paid`, `Cancelled`, advanced multi-filter & sort sheet by date range, property, status, payment status, and payment medium, `+ New Booking` CTA, `#N-YY` badges, `tabular-nums` balances, one-tap WhatsApp links).
  - `src/components/BookingFormSheet.tsx` & `src/components/AddPaymentDrawer.tsx` (sticky `Details` / `Payments` switcher, repeat-customer lookup, live check-out calculation including Half-Day `0.5`, live `Pending Balance` tile, and chronological payment history).

## Phase 3 — CEO Owner Amounts
- **Database & Data Layer:** `supabase/migrations/003_owner_amounts.sql`, `src/lib/ownerAmounts.ts`, `src/types/ownerAmounts.ts`.
- **CEO-Only Owner Amounts UI:**
  - `src/pages/OwnerAmountsPage.tsx` (strictly blocked for `booking_manager`; Forest Ink header showing `Total Pending Payments`).
  - `src/components/EditOwnerAmountsSheet.tsx`, `src/components/ManageOwnersSheet.tsx`, `src/components/PropertyOwnerDetailView.tsx`, and `src/components/AddOwnerTransferDrawer.tsx`.

## Phase 4 — Google Contacts Integration (Live)
- **Uniform Property Codes:** Reads property codes directly from `public.properties.property_code` (single source of truth, supports 1–4 uppercase letters/digits like `C`, `BWY`, `MAL1`; `public.properties` is never modified). `004_property_codes.sql` keeps the legacy `property_internal.property_code` constraint aligned (`^[A-Z0-9]{0,4}$`).
- **Edge Function (`supabase/functions/google-contacts/`):**
  - `index.ts`: verifies caller JWT + `booking_manager`/`ceo` role; exchanges `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN` from `Deno.env` for short-lived access tokens; supports `search` and `sync` reading `properties.property_code`.
  - `names.ts` & `names.test.ts`: contact name composer, `MonDD` date formatter, E.164 phone normalizer, and legacy contact name parser.
  - Name format: `R <AppCodes... LegacyCodes...> <AppDates... LegacyDates...> <Guest> <Company>` — space-separated property codes (`MAL1 Q C`), **newest-first** ordering with pre-app legacy bookings appended at the end; skips missing codes while keeping dates; if all app bookings are cancelled, preserves legacy codes/dates or falls back to `R <Guest> <Company>`.
- **Pre-App Legacy History (`005_customer_legacy_history.sql`):**
  - Snapshots original pre-app Google Contact name + space-separated legacy codes & dates onto `customers` (`legacy_google_contact_name`, `legacy_property_codes`, `legacy_check_in_dates`, `legacy_snapshot_captured`) on first link — stored as customer history for Google Contacts sync only (not created as `bookings` rows).
  - Backs up the untouched original Google Contact name into Google Contacts Notes (`biographies`).
  - Editable `Legacy Contact History (Pre-App)` panel in `BookingFormSheet` backed by `src/lib/legacyContactParser.ts`.
- **Frontend & Notifications:**
  - `src/lib/googleContacts.ts` & `src/types/googleContacts.ts` (invokes `google-contacts` Edge Function with user JWT; zero Google credentials in frontend).
  - `src/lib/toast.tsx` & `src/components/ToastViewport.tsx` mounted in `AppShell.tsx` (flat Sage success / Peach warning toasts that outlive sheet close).
  - `ManageOwnersSheet`: displays each property's `properties.property_code` as a read-only tabular pill alongside owner assignment.
  - `BookingFormSheet`: single unified search field in Guest Info querying both saved customers (`Past Guest`) and Google Contacts (`Google`) in one deduplicated list (auto-extracting cleaned guest name + legacy history when a Google Contact is picked); background `sync` after every save (create/edit/cancel; also re-syncs the previous customer if the booking moved) without ever blocking saving.
- **Deployment Status:** Migrations `004` & `005` applied, Google OAuth secrets configured, and `google-contacts` Edge Function deployed and tested live. (To redeploy after future Edge Function edits: `npx supabase functions deploy google-contacts`.)

## Phase 5 — Extra Expenses & Pending (No-Advance) Booking Workflow
- **Extra Expenses (`009_booking_extra_expenses.sql`):**
  - Added `extra_expense numeric(12,2) not null default 0 check (extra_expense >= 0)` and `extra_expense_description text` to `public.bookings`.
  - Updated `src/types/bookings.ts`, `src/lib/bookings.ts`, and `src/components/BookingFormSheet.tsx` with optional **Extra Expense (AED)** and **Expense Description** inputs inside the Pricing card.
- **Pending (No-Advance) Workflow (`010_pending_booking_workflow.sql`):**
  - Defaulted `public.bookings.status` to `'pending'`, added `confirm_pending_booking_after_payment` trigger on `public.payments` to auto-flip `'pending'` bookings to `'confirmed'` when any payment is logged, updated `prevent_overlapping_bookings()` for `'pending' ↔ 'confirmed'` transitions, and backfilled existing upcoming unpaid confirmed bookings to `'pending'`.
  - **Booking Form (`BookingFormSheet.tsx`):** Booking Status is now selectable on creation (defaults to `Pending (No Advance)`, with `Confirmed` selectable manually; `Cancelled` on edit) and updates immediately in the UI when a payment is logged.
  - **Cards & Quick Filters (`BookingCard.tsx`, `BookingsPage.tsx`, `bookingFilters.ts`, `BookingFilterSheet.tsx`):** Separated card badges into `Pending` (light red with dashed border, `No advance paid`), `Final Amount Pending` (Peach), `Fully Paid` (Sage), and `Cancelled` (solid Terracotta); added `Pending` quick filter pill and excluded Pending bookings from `Final Amount Pending`.
  - **Availability Calendars (`availability.ts`, `availability.test.ts`, `AvailabilityPage.tsx`, `AvailabilityCalendarSheet.tsx`, `theme.css`):** Added `booked_pending` calendar day status (still blocks dates) — Confirmed Booked renders in solid Deep Rust, Pending renders in light red (`Terracotta`) with a dashed Deep Rust border, updated in both calendars and legends.
  - **CEO Owner Amounts (`ownerAmounts.ts`):** Filtered to `.eq('status', 'confirmed')` so Pending bookings stay hidden from owner payouts until confirmed.

## Phase 6 — Day Types, Special Days, Verification, Year Selector & Bulk Edit
- **Database Schema & RPC (`011_day_types_verification_and_bulk_edit.sql`):**
  - Added `public.day_types` (seeded with system types `Working Day` / `Holiday` plus custom types `Eid al-Fitr`, `Eid al-Adha`, `National Holiday`, protected by `protect_system_day_types` trigger and CEO-only update/delete RLS) and `public.special_days` (date-keyed overrides with `set_special_days_updated_at` trigger and ops staff RLS).
  - Extended `public.bookings` with `day_type_id` (backfilled and set `NOT NULL`), `day_type_manual`, `is_verified`, `verified_at`, and `verified_by`, plus indexes on all foreign keys.
  - Added `resolve_auto_day_type_id(date)` (`special_days` > Friday/Saturday `holiday` > Sunday–Thursday `working_day`), `sync_booking_day_type_and_verification` trigger (preserving `day_type_manual = true` overrides and stamping `verified_at`/`verified_by`), `sync_bookings_on_special_day_change` trigger, and atomic `bulk_update_bookings(...)` RPC.
- **Bookings Operations UI & Data Layer:**
  - `src/lib/dayTypes.ts`, `src/types/bookings.ts`, `src/lib/bookings.ts`, and `src/lib/bookingFilters.ts`: Day Types & Special Days CRUD, `resolvePreviewDayType`, `bulkUpdateBookings` RPC wrapper, year derivation (`selectedYear`), `dayTypeIds`, and `verificationFilter`.
  - `src/pages/BookingsPage.tsx`, `src/components/BookingCard.tsx`, `src/components/BookingFilterSheet.tsx`: scrollable Year Selector pill row (`All`, `2027`, `2026`, ...), `Day Types` and `Select` toolbar with sticky `Bulk Edit` bar, Day Type & Sage `Verified` badges, and multi-select Day Type + Verification filters.
  - `src/components/BookingFormSheet.tsx`: Day Type selector with live `Auto:` preview, manual override & `Reset to Auto`, inline custom day-type creation, Verification toggle tile, and CEO-only Owner Amount & Live Profit card (`isCeo` gated, saved via `upsertOwnerAmount`).
  - `src/components/BulkEditBookingsSheet.tsx` & `src/components/ManageDayTypesSheet.tsx`: batch Day Type / Special Days / Final Amount Medium editing and Day Types + Special Days Calendar range management.

## Phases 7–9 — CEO Analytics, Yearly Comparison & Profit Ledger (Insights)
- **Database RPCs (`012_ceo_analytics_rpcs.sql`):**
  - Added strict CEO-only (`is_ceo()` + `42501` guard, `SECURITY DEFINER`, `set search_path = ''`) RPCs: `get_ceo_available_years()`, `get_ceo_overall_year(p_year)`, `get_ceo_yearly_comparison(p_years)`, and `get_ceo_booking_profit_rows(p_year)`.
  - Enforced unified profit math (`customer_amount - owner_amount - extra_expense` on `confirmed` bookings with an `owner_payouts` row) and `Asia/Dubai` elapsed-day `daily_profit` calculations.
- **CEO Insights UI & Charts (`recharts`, `react-is`):**
  - `src/types/auth.ts`, `src/components/BottomNav.tsx`, `src/components/AppShell.tsx`: added CEO-only `Insights` tab (`TrendingUp` icon, compact spacing on 6-tab bar, strictly hidden and guarded for `booking_manager`).
  - `src/types/analytics.ts`, `src/lib/analytics.ts`, `src/pages/AnalyticsPage.tsx`: typed RPC wrappers & normalizers, Recharts series builder, YoY formatting, RFC-4180 + formula-guarded CSV export, Forest Ink header with 3-tab switcher (`Overall | Yearly | Bookings`), and missing-owner drilldown.
  - `src/components/CeoOverallSection.tsx`, `src/components/CeoYearlyComparisonSection.tsx`, `src/components/CeoIndividualResortsSection.tsx`: Forest Ink daily profit hero KPI & 2×3 summary grid, Integrity Check card, Recharts Profit by Resort `BarChart` + resort Cards/Table breakdown, 3 multi-year Recharts `LineChart`s + Month × Year YoY tables, and filterable per-booking profit ledger with CSV export and inline Set/Edit Owner Amount drawer.
- **Verification:**
  - `node --experimental-strip-types --test src/lib/availability.test.ts src/lib/dayTypes.test.ts src/lib/analytics.test.ts`: 25/25 passed.
  - `npm run build` (`tsc -b && vite build`): exited 0.
  - Live Supabase (`jqovnklrldqvayqvcmsx`) verification: migrations `011` & `012` applied, `public.properties` untouched, `booking_manager` vs `ceo` RLS/RPC checks passed, and `security` + `performance` advisors clean.
