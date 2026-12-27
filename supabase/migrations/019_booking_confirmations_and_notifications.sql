-- 019_booking_confirmations_and_notifications.sql
-- Guest Entry Form, Emirates ID Verification, 2-Day Auto-Deletion, and Team Notifications:
--   1. Additive security_deposit column (default AED 500) on public.bookings.
--   2. Private Storage buckets: guest-id-documents & booking-signatures (public = false, no client policies).
--   3. public.booking_terms_templates (seeded v1 with 4 English clauses) + CEO-only save RPC.
--   4. public.booking_confirmations (1 row per booking, hashed single-use token, snapshots, ID lifecycle).
--   5. public.ops_notifications (Realtime enabled) + public.push_subscriptions.
--   6. Unexposed private_ops schema with random cron secret + pg_cron/pg_net daily ID cleanup job.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Additive security_deposit column on public.bookings
-- ============================================================================

alter table public.bookings
  add column if not exists security_deposit numeric(12,2) not null default 500
  check (security_deposit >= 0);

-- ============================================================================
-- 2. Private Storage buckets (strictly private; Edge Functions use service role)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'guest-id-documents',
    'guest-id-documents',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
  ),
  (
    'booking-signatures',
    'booking-signatures',
    false,
    2097152,
    array['image/png']
  )
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Intentionally NO storage.objects policies for anon or authenticated.
-- All reads, uploads, signed URLs, and deletions go through Edge Functions.

-- ============================================================================
-- 3. Company-wide booking terms templates
-- ============================================================================

create table if not exists public.booking_terms_templates (
  id uuid primary key default gen_random_uuid(),
  version int not null unique check (version >= 1),
  title text not null default 'Terms and Undertakings',
  clauses jsonb not null check (jsonb_typeof(clauses) = 'array' and jsonb_array_length(clauses) >= 1),
  is_active boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists booking_terms_templates_single_active_idx
  on public.booking_terms_templates (is_active)
  where is_active = true;

create index if not exists booking_terms_templates_updated_by_idx
  on public.booking_terms_templates (updated_by);

create or replace trigger set_booking_terms_templates_updated_at
  before update on public.booking_terms_templates
  for each row
  execute function public.set_updated_at();

alter table public.booking_terms_templates enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_terms_templates' and policyname = 'Operations staff can read booking terms templates'
  ) then
    create policy "Operations staff can read booking terms templates"
      on public.booking_terms_templates
      for select
      to authenticated
      using ((select public.get_user_role()) in ('booking_manager', 'ceo'));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_terms_templates' and policyname = 'CEO can insert booking terms templates'
  ) then
    create policy "CEO can insert booking terms templates"
      on public.booking_terms_templates
      for insert
      to authenticated
      with check ((select public.is_ceo()));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_terms_templates' and policyname = 'CEO can update booking terms templates'
  ) then
    create policy "CEO can update booking terms templates"
      on public.booking_terms_templates
      for update
      to authenticated
      using ((select public.is_ceo()))
      with check ((select public.is_ceo()));
  end if;
end $$;

insert into public.booking_terms_templates (version, title, clauses, is_active)
values (
  1,
  'Terms and Undertakings',
  jsonb_build_array(
    jsonb_build_object(
      'number', 1,
      'text', 'I, the undersigned, agree to take care of all facilities, including the rooms, kitchen and majlis, and not to tamper with any furnishings, equipment or supplies. I accept responsibility for any damage occurring on the premises and agree to cover the cost. I also agree to keep all areas clean and to grill or light fires only in designated areas. I accept full responsibility if I fail to follow these requirements.'
    ),
    jsonb_build_object(
      'number', 2,
      'text', 'The renter and accompanying guests accept responsibility for any injury or harm they suffer on the premises. They agree not to claim compensation from the owner for financial or non-financial harm and release the owner from liability in this regard.'
    ),
    jsonb_build_object(
      'number', 3,
      'text', 'The renter and accompanying guests agree to follow the farm rules and respect others throughout their stay.'
    ),
    jsonb_build_object(
      'number', 4,
      'text', 'The renter agrees to leave at the agreed departure time and to pay any additional fees resulting from a late departure.'
    )
  ),
  true
)
on conflict (version) do nothing;

create or replace function public.save_booking_terms_template(
  p_title text,
  p_clauses jsonb
)
returns public.booking_terms_templates
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_clean_title text;
  v_clean_clauses jsonb := '[]'::jsonb;
  v_item jsonb;
  v_text text;
  v_idx int := 0;
  v_next_version int;
  v_row public.booking_terms_templates;
begin
  if not (select public.is_ceo()) then
    raise exception 'CEO access required.' using errcode = '42501';
  end if;

  v_clean_title := coalesce(nullif(trim(coalesce(p_title, '')), ''), 'Terms and Undertakings');

  if p_clauses is null or jsonb_typeof(p_clauses) <> 'array' then
    raise exception 'Clauses must be a non-empty list.' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_clauses)
  loop
    if jsonb_typeof(v_item) = 'string' then
      v_text := trim(v_item #>> '{}');
    elsif jsonb_typeof(v_item) = 'object' then
      v_text := trim(coalesce(v_item ->> 'text', ''));
    else
      v_text := '';
    end if;

    if v_text <> '' then
      v_idx := v_idx + 1;
      v_clean_clauses := v_clean_clauses || jsonb_build_array(
        jsonb_build_object('number', v_idx, 'text', v_text)
      );
    end if;
  end loop;

  if v_idx = 0 then
    raise exception 'Include at least one terms clause.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('booking_terms_templates:save'));

  select coalesce(max(t.version), 0) + 1
  into v_next_version
  from public.booking_terms_templates as t;

  update public.booking_terms_templates
  set is_active = false
  where is_active = true;

  insert into public.booking_terms_templates (
    version,
    title,
    clauses,
    is_active,
    updated_by
  )
  values (
    v_next_version,
    v_clean_title,
    v_clean_clauses,
    true,
    (select auth.uid())
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.save_booking_terms_template(text, jsonb) from public, anon;
grant execute on function public.save_booking_terms_template(text, jsonb) to authenticated;

-- ============================================================================
-- 4. Booking confirmations & Emirates ID / Passport lifecycle
-- ============================================================================

create table if not exists public.booking_confirmations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  status text not null default 'sent' check (status in ('sent', 'received', 'id_reupload_requested')),
  token_hash text unique,
  token_purpose text not null default 'full_confirmation' check (token_purpose in ('full_confirmation', 'id_reupload')),
  token_expires_at timestamptz,
  token_sent_at timestamptz not null default now(),
  token_sent_by uuid references public.profiles (id) on delete set null,
  reupload_reason text,
  signed_at timestamptz,
  signer_full_name text,
  guest_nationality text,
  adults_count int check (adults_count is null or adults_count >= 0),
  children_count int check (children_count is null or children_count >= 0),
  guest_requests text,
  signature_path text,
  terms_version int,
  terms_snapshot jsonb,
  booking_snapshot jsonb,
  signer_ip text,
  signer_user_agent text,
  id_document_type text check (id_document_type is null or id_document_type in ('emirates_id', 'passport')),
  id_front_path text,
  id_back_path text,
  id_uploaded_by text check (id_uploaded_by is null or id_uploaded_by in ('guest', 'staff')),
  id_uploaded_by_user_id uuid references public.profiles (id) on delete set null,
  id_uploaded_at timestamptz,
  id_check_warning boolean not null default false,
  id_check_note text,
  id_deleted_at timestamptz,
  id_deletion_reason text check (id_deletion_reason is null or id_deletion_reason in ('auto_post_stay', 'auto_cancelled', 'manual_staff', 'rejected_reupload')),
  confirmation_message_sent_at timestamptz,
  confirmation_message_sent_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists booking_confirmations_status_idx
  on public.booking_confirmations (status);

create index if not exists booking_confirmations_pending_id_cleanup_idx
  on public.booking_confirmations (booking_id)
  where id_deleted_at is null and (id_front_path is not null or id_back_path is not null);

create index if not exists booking_confirmations_token_sent_by_idx
  on public.booking_confirmations (token_sent_by);

create index if not exists booking_confirmations_id_uploaded_by_user_id_idx
  on public.booking_confirmations (id_uploaded_by_user_id);

create index if not exists booking_confirmations_confirmation_sent_by_idx
  on public.booking_confirmations (confirmation_message_sent_by);

create or replace trigger set_booking_confirmations_updated_at
  before update on public.booking_confirmations
  for each row
  execute function public.set_updated_at();

alter table public.booking_confirmations enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_confirmations' and policyname = 'Operations staff can read booking confirmations'
  ) then
    create policy "Operations staff can read booking confirmations"
      on public.booking_confirmations
      for select
      to authenticated
      using ((select public.get_user_role()) in ('booking_manager', 'ceo'));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_confirmations' and policyname = 'Operations staff can insert booking confirmations'
  ) then
    create policy "Operations staff can insert booking confirmations"
      on public.booking_confirmations
      for insert
      to authenticated
      with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_confirmations' and policyname = 'Operations staff can update booking confirmations'
  ) then
    create policy "Operations staff can update booking confirmations"
      on public.booking_confirmations
      for update
      to authenticated
      using ((select public.get_user_role()) in ('booking_manager', 'ceo'))
      with check ((select public.get_user_role()) in ('booking_manager', 'ceo'));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'booking_confirmations' and policyname = 'CEO can delete booking confirmations'
  ) then
    create policy "CEO can delete booking confirmations"
      on public.booking_confirmations
      for delete
      to authenticated
      using ((select public.is_ceo()));
  end if;
end $$;

-- ============================================================================
-- 5. Team in-app notifications (Realtime) & Web Push subscriptions
-- ============================================================================

create table if not exists public.ops_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete cascade,
  type text not null check (type in ('guest_form_submitted', 'guest_id_reuploaded')),
  title text not null,
  body text not null,
  metadata jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists ops_notifications_recipient_created_idx
  on public.ops_notifications (recipient_id, created_at desc);

create index if not exists ops_notifications_recipient_unread_idx
  on public.ops_notifications (recipient_id)
  where read_at is null;

create index if not exists ops_notifications_booking_id_idx
  on public.ops_notifications (booking_id);

alter table public.ops_notifications enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'ops_notifications' and policyname = 'Staff can read own notifications'
  ) then
    create policy "Staff can read own notifications"
      on public.ops_notifications
      for select
      to authenticated
      using (
        (select auth.uid()) = recipient_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'ops_notifications' and policyname = 'Staff can update own notifications'
  ) then
    create policy "Staff can update own notifications"
      on public.ops_notifications
      for update
      to authenticated
      using (
        (select auth.uid()) = recipient_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      )
      with check (
        (select auth.uid()) = recipient_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'ops_notifications' and policyname = 'Staff can delete own notifications'
  ) then
    create policy "Staff can delete own notifications"
      on public.ops_notifications
      for delete
      to authenticated
      using (
        (select auth.uid()) = recipient_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ops_notifications'
  ) then
    alter publication supabase_realtime add table public.ops_notifications;
  end if;
end $$;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

create or replace trigger set_push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row
  execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Staff can read own push subscriptions'
  ) then
    create policy "Staff can read own push subscriptions"
      on public.push_subscriptions
      for select
      to authenticated
      using (
        (select auth.uid()) = user_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Staff can insert own push subscriptions'
  ) then
    create policy "Staff can insert own push subscriptions"
      on public.push_subscriptions
      for insert
      to authenticated
      with check (
        (select auth.uid()) = user_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Staff can update own push subscriptions'
  ) then
    create policy "Staff can update own push subscriptions"
      on public.push_subscriptions
      for update
      to authenticated
      using (
        (select auth.uid()) = user_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      )
      with check (
        (select auth.uid()) = user_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'Staff can delete own push subscriptions'
  ) then
    create policy "Staff can delete own push subscriptions"
      on public.push_subscriptions
      for delete
      to authenticated
      using (
        (select auth.uid()) = user_id
        and (select public.get_user_role()) in ('booking_manager', 'ceo')
      );
  end if;
end $$;

-- ============================================================================
-- 6. Private internal cron secret + pg_cron / pg_net daily ID cleanup job
-- ============================================================================

create schema if not exists private_ops;
revoke all on schema private_ops from public, anon, authenticated;
grant usage on schema private_ops to service_role;

create table if not exists private_ops.internal_secrets (
  key text primary key,
  value text not null,
  created_at timestamptz not null default now()
);

alter table private_ops.internal_secrets enable row level security;
revoke all on table private_ops.internal_secrets from public, anon, authenticated;
grant select on table private_ops.internal_secrets to service_role;

insert into private_ops.internal_secrets (key, value)
values ('cron_cleanup_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function public.verify_cron_cleanup_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private_ops.internal_secrets
    where key = 'cron_cleanup_secret'
      and value = p_secret
  );
$$;

revoke execute on function public.verify_cron_cleanup_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_cleanup_secret(text) to service_role;

create or replace function private_ops.invoke_cleanup_expired_ids()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_request_id bigint;
begin
  select value
  into v_secret
  from private_ops.internal_secrets
  where key = 'cron_cleanup_secret'
  limit 1;

  if v_secret is null or v_secret = '' then
    raise exception 'cron_cleanup_secret is missing from private_ops.internal_secrets';
  end if;

  select net.http_post(
    url := 'https://jqovnklrldqvayqvcmsx.supabase.co/functions/v1/cleanup-expired-ids',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := '{}'::jsonb
  )
  into v_request_id;

  return v_request_id;
end;
$$;

revoke execute on function private_ops.invoke_cleanup_expired_ids() from public, anon, authenticated;

do $$
declare
  v_existing_job_id bigint;
begin
  select jobid
  into v_existing_job_id
  from cron.job
  where jobname = 'cleanup-expired-guest-ids'
  limit 1;

  if v_existing_job_id is not null then
    perform cron.unschedule(v_existing_job_id);
  end if;

  -- Daily at 23:00 UTC = 03:00 Asia/Dubai
  perform cron.schedule(
    'cleanup-expired-guest-ids',
    '0 23 * * *',
    'select private_ops.invoke_cleanup_expired_ids();'
  );
end $$;
