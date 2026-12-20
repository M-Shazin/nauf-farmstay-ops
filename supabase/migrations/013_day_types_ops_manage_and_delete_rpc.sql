-- 013_day_types_ops_manage_and_delete_rpc.sql
-- Allow both booking_manager and ceo to update/delete custom day_types,
-- and provide an atomic RPC to delete a custom day type even when referenced
-- by special_days or bookings (resetting affected bookings to Automatic).
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Update RLS policies on public.day_types (ops staff for custom types)
-- ============================================================================

drop policy if exists "CEO can update custom day_types" on public.day_types;
drop policy if exists "CEO can delete custom day_types" on public.day_types;
drop policy if exists "Ops staff can update custom day_types" on public.day_types;
drop policy if exists "Ops staff can delete custom day_types" on public.day_types;

create policy "Ops staff can update custom day_types"
  on public.day_types for update to authenticated
  using (
    (select public.get_user_role()) in ('booking_manager', 'ceo')
    and is_system = false
  )
  with check (
    (select public.get_user_role()) in ('booking_manager', 'ceo')
    and is_system = false
  );

create policy "Ops staff can delete custom day_types"
  on public.day_types for delete to authenticated
  using (
    (select public.get_user_role()) in ('booking_manager', 'ceo')
    and is_system = false
  );

-- ============================================================================
-- 2. Atomic Delete RPC for Custom Day Types
-- ============================================================================

create or replace function public.delete_custom_day_type(p_day_type_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_role text;
  v_is_system boolean;
  v_bookings_reset int := 0;
  v_special_days_deleted int := 0;
begin
  v_uid := (select auth.uid());
  v_role := (select public.get_user_role());

  if v_uid is null or coalesce(v_role, '') not in ('booking_manager', 'ceo') then
    raise exception 'Unauthorized.'
      using errcode = '42501';
  end if;

  select dt.is_system
  into v_is_system
  from public.day_types as dt
  where dt.id = p_day_type_id
  for update;

  if not found then
    raise exception 'Day type not found.'
      using errcode = 'P0002';
  end if;

  if v_is_system then
    raise exception 'System day types cannot be deleted.'
      using errcode = '42501';
  end if;

  -- Count all affected bookings before deleting special_days (the after-delete
  -- trigger on special_days immediately resets non-manual bookings on those dates).
  select count(*)::int
  into v_bookings_reset
  from public.bookings as b
  where b.day_type_id = p_day_type_id;

  -- Delete matching special_days first so resolve_auto_day_type_id() falls back
  -- to Fri/Sat Holiday / Sun-Thu Working Day instead of the deleted day type.
  delete from public.special_days
  where day_type_id = p_day_type_id;

  get diagnostics v_special_days_deleted = row_count;

  -- Reset any remaining bookings referencing this day type (including manual overrides).
  update public.bookings
  set
    day_type_manual = false,
    day_type_id = public.resolve_auto_day_type_id(check_in_date)
  where day_type_id = p_day_type_id;

  delete from public.day_types
  where id = p_day_type_id;

  return jsonb_build_object(
    'deleted_id', p_day_type_id,
    'bookings_reset', v_bookings_reset,
    'special_days_deleted', v_special_days_deleted
  );
end;
$$;

revoke execute on function public.delete_custom_day_type(uuid) from public, anon;
grant execute on function public.delete_custom_day_type(uuid) to authenticated;
