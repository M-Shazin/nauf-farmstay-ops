-- 014_ops_delete_booking.sql
-- Allow both booking_manager and ceo to delete bookings that are NOT linked to
-- an owner transfer, while keeping owner-transfer details completely hidden from
-- booking_manager staff.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Update DELETE RLS policy on public.bookings
-- ============================================================================

drop policy if exists "Only CEO can delete bookings" on public.bookings;
drop policy if exists "Ops staff can delete bookings" on public.bookings;

create policy "Ops staff can delete bookings"
  on public.bookings for delete to authenticated
  using ((select public.get_user_role()) in ('booking_manager', 'ceo'));

-- ============================================================================
-- 2. BEFORE DELETE trigger preventing deletion of transferred bookings
-- ============================================================================

create or replace function public.prevent_deleting_transferred_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.owner_transfer_bookings as otb
    where otb.booking_id = old.id
  ) then
    if (select public.is_ceo()) then
      raise exception 'This booking is already included in an owner transfer and cannot be deleted. Cancel it instead or remove the transfer first.'
        using errcode = '23503';
    else
      raise exception 'This booking is locked and cannot be deleted. Please cancel it instead or contact the CEO.'
        using errcode = '42501';
    end if;
  end if;

  return old;
end;
$$;

drop trigger if exists a_prevent_deleting_transferred_booking on public.bookings;
create trigger a_prevent_deleting_transferred_booking
  before delete on public.bookings
  for each row
  execute function public.prevent_deleting_transferred_booking();

-- ============================================================================
-- 3. Pre-check RPC: get_booking_delete_status(p_booking_id uuid)
--    Returns only { can_delete, block_reason } without leaking owner-transfer
--    details to booking_manager staff.
-- ============================================================================

create or replace function public.get_booking_delete_status(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_role text;
  v_exists boolean;
  v_is_locked boolean;
  v_block_reason text := null;
begin
  v_uid := (select auth.uid());
  v_role := (select public.get_user_role());

  if v_uid is null or coalesce(v_role, '') not in ('booking_manager', 'ceo') then
    raise exception 'Unauthorized.'
      using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.bookings as b
    where b.id = p_booking_id
  )
  into v_exists;

  if not v_exists then
    raise exception 'Booking not found.'
      using errcode = 'P0002';
  end if;

  select exists (
    select 1
    from public.owner_transfer_bookings as otb
    where otb.booking_id = p_booking_id
  )
  into v_is_locked;

  if v_is_locked then
    if v_role = 'ceo' then
      v_block_reason := 'This booking is already included in an owner transfer and cannot be deleted. Cancel it instead or remove the transfer first.';
    else
      v_block_reason := 'This booking is locked and cannot be deleted. Please cancel it instead or contact the CEO.';
    end if;
  end if;

  return jsonb_build_object(
    'can_delete', not v_is_locked,
    'block_reason', v_block_reason
  );
end;
$$;

revoke execute on function public.get_booking_delete_status(uuid) from public, anon;
grant execute on function public.get_booking_delete_status(uuid) to authenticated;

-- ============================================================================
-- 4. Atomic Delete RPC: delete_booking(p_booking_id uuid)
-- ============================================================================

create or replace function public.delete_booking(p_booking_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_role text;
  v_booking record;
  v_payments_deleted int := 0;
begin
  v_uid := (select auth.uid());
  v_role := (select public.get_user_role());

  if v_uid is null or coalesce(v_role, '') not in ('booking_manager', 'ceo') then
    raise exception 'Unauthorized.'
      using errcode = '42501';
  end if;

  select b.id, b.booking_code, b.customer_id
  into v_booking
  from public.bookings as b
  where b.id = p_booking_id
  for update;

  if not found then
    raise exception 'Booking not found.'
      using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from public.owner_transfer_bookings as otb
    where otb.booking_id = p_booking_id
  ) then
    if v_role = 'ceo' then
      raise exception 'This booking is already included in an owner transfer and cannot be deleted. Cancel it instead or remove the transfer first.'
        using errcode = '23503';
    else
      raise exception 'This booking is locked and cannot be deleted. Please cancel it instead or contact the CEO.'
        using errcode = '42501';
    end if;
  end if;

  select count(*)::int
  into v_payments_deleted
  from public.payments as p
  where p.booking_id = p_booking_id;

  delete from public.bookings
  where id = p_booking_id;

  return jsonb_build_object(
    'deleted_id', v_booking.id,
    'booking_code', v_booking.booking_code,
    'customer_id', v_booking.customer_id,
    'payments_deleted', v_payments_deleted
  );
end;
$$;

revoke execute on function public.delete_booking(uuid) from public, anon;
grant execute on function public.delete_booking(uuid) to authenticated;
