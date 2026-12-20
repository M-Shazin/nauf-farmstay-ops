-- 015_owner_payment_allocation.sql
-- Redesigned Owner Payment Allocation workflow:
-- 1. Allow amount_transferred >= 0 on public.owner_transfers (supports allocating existing credit with AED 0 new payment).
-- 2. Add allocated_amount to public.owner_transfer_bookings to track exact cash assigned to each booking.
-- 3. Add atomic CEO-only RPC public.record_owner_payment(...) with per-property advisory lock and strict validation.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Allow zero-amount transfers (pure credit allocations)
-- ============================================================================

alter table public.owner_transfers
  drop constraint if exists owner_transfers_amount_transferred_check;

alter table public.owner_transfers
  add constraint owner_transfers_amount_transferred_check
  check (amount_transferred >= 0);

-- ============================================================================
-- 2. Track per-booking allocated amount on owner_transfer_bookings
-- ============================================================================

alter table public.owner_transfer_bookings
  add column if not exists allocated_amount numeric(12,2) not null default 0
  check (allocated_amount >= 0);

-- Safe backfill for any existing linked rows (no-op if empty)
update public.owner_transfer_bookings as otb
set allocated_amount = coalesce(op.owner_amount, 0)
from public.owner_payouts as op
where op.booking_id = otb.booking_id
  and otb.allocated_amount = 0;

-- ============================================================================
-- 3. Atomic CEO-only RPC: public.record_owner_payment
-- ============================================================================

create or replace function public.record_owner_payment(
  p_property_id uuid,
  p_owner_id uuid,
  p_amount_transferred numeric,
  p_notes text default null,
  p_allocations jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_amount_transferred numeric(12,2);
  v_allocations jsonb;
  v_existing_credit numeric(12,2);
  v_total_allocated numeric(12,2) := 0;
  v_seen_booking_ids uuid[] := array[]::uuid[];
  v_item jsonb;
  v_booking_id uuid;
  v_owner_amount numeric(12,2);
  v_booking_property_id uuid;
  v_booking_status text;
  v_transfer record;
  v_payout_row record;
  v_link_row record;
  v_booking_code text;
  v_result_bookings jsonb := '[]'::jsonb;
  v_result_payouts jsonb := '[]'::jsonb;
begin
  if not (select public.is_ceo()) then
    raise exception 'CEO access required.' using errcode = '42501';
  end if;

  if p_property_id is null then
    raise exception 'Property ID is required.' using errcode = '22023';
  end if;

  if p_amount_transferred is null then
    raise exception 'Enter a valid payment amount of 0 or greater.' using errcode = '22023';
  end if;

  v_amount_transferred := round(p_amount_transferred, 2);
  if v_amount_transferred < 0 then
    raise exception 'Payment amount cannot be negative.' using errcode = '22023';
  end if;

  v_allocations := coalesce(p_allocations, '[]'::jsonb);
  if jsonb_typeof(v_allocations) <> 'array' then
    raise exception 'Allocations must be a JSON array.' using errcode = '22023';
  end if;

  if v_amount_transferred = 0 and jsonb_array_length(v_allocations) = 0 then
    raise exception 'Enter a payment amount or select at least one booking.' using errcode = '22023';
  end if;

  -- Serialize concurrent owner payment recordings for the same property
  perform pg_advisory_xact_lock(hashtext('owner_transfer:' || p_property_id::text));

  -- Compute existing unallocated credit for this property
  select (
    coalesce((
      select sum(t.amount_transferred)
      from public.owner_transfers as t
      where t.property_id = p_property_id
    ), 0)
    - coalesce((
      select sum(otb.allocated_amount)
      from public.owner_transfer_bookings as otb
      join public.owner_transfers as t on t.id = otb.transfer_id
      where t.property_id = p_property_id
    ), 0)
  )::numeric(12,2)
  into v_existing_credit;

  -- Validate all allocation entries before writing anything
  for v_item in select * from jsonb_array_elements(v_allocations)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Each allocation entry must be an object.' using errcode = '22023';
    end if;

    begin
      v_booking_id := (v_item ->> 'booking_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Invalid booking_id in allocations.' using errcode = '22023';
    end;

    if v_booking_id is null then
      raise exception 'Allocation booking_id cannot be null.' using errcode = '22023';
    end if;

    if v_booking_id = any(v_seen_booking_ids) then
      raise exception 'Duplicate booking_id in allocations.' using errcode = '22023';
    end if;
    v_seen_booking_ids := array_append(v_seen_booking_ids, v_booking_id);

    begin
      v_owner_amount := round((v_item ->> 'owner_amount')::numeric, 2);
    exception when invalid_text_representation then
      raise exception 'Invalid owner_amount in allocations.' using errcode = '22023';
    end;

    if v_owner_amount is null or v_owner_amount < 0 then
      raise exception 'Owner amount must be 0 or greater for every selected booking.' using errcode = '22023';
    end if;

    select b.property_id, b.status
    into v_booking_property_id, v_booking_status
    from public.bookings as b
    where b.id = v_booking_id;

    if not found then
      raise exception 'One of the selected bookings could not be found.' using errcode = '22023';
    end if;

    if v_booking_property_id is distinct from p_property_id then
      raise exception 'All selected bookings must belong to this property.' using errcode = '22023';
    end if;

    if v_booking_status <> 'confirmed' then
      raise exception 'Only confirmed bookings can be included in an owner payment.' using errcode = '22023';
    end if;

    if exists (
      select 1
      from public.owner_transfer_bookings as otb
      where otb.booking_id = v_booking_id
    ) then
      raise exception 'One of the selected bookings has already been paid in another transfer.' using errcode = '23505';
    end if;

    v_total_allocated := round(v_total_allocated + v_owner_amount, 2);
  end loop;

  if v_total_allocated > round(v_existing_credit + v_amount_transferred, 2) then
    raise exception 'Allocated total exceeds available cash.' using errcode = '22023';
  end if;

  -- Record transfer header
  insert into public.owner_transfers (
    property_id,
    owner_id,
    amount_transferred,
    notes,
    recorded_by
  )
  values (
    p_property_id,
    p_owner_id,
    v_amount_transferred,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  returning
    id,
    property_id,
    owner_id,
    amount_transferred,
    notes,
    created_at,
    recorded_by
  into v_transfer;

  -- Upsert owner_payouts and link owner_transfer_bookings for each allocation
  for v_item in select * from jsonb_array_elements(v_allocations)
  loop
    v_booking_id := (v_item ->> 'booking_id')::uuid;
    v_owner_amount := round((v_item ->> 'owner_amount')::numeric, 2);

    insert into public.owner_payouts (
      booking_id,
      owner_amount,
      payout_status
    )
    values (
      v_booking_id,
      v_owner_amount,
      'paid'
    )
    on conflict (booking_id) do update
      set owner_amount = excluded.owner_amount,
          payout_status = 'paid'
    returning id, booking_id, owner_amount, updated_at
    into v_payout_row;

    insert into public.owner_transfer_bookings (
      transfer_id,
      booking_id,
      allocated_amount
    )
    values (
      v_transfer.id,
      v_booking_id,
      v_owner_amount
    )
    returning id, transfer_id, booking_id, allocated_amount
    into v_link_row;

    select b.booking_code
    into v_booking_code
    from public.bookings as b
    where b.id = v_booking_id;

    v_result_payouts := v_result_payouts || jsonb_build_array(
      jsonb_build_object(
        'id', v_payout_row.id,
        'booking_id', v_payout_row.booking_id,
        'owner_amount', v_payout_row.owner_amount,
        'updated_at', v_payout_row.updated_at
      )
    );

    v_result_bookings := v_result_bookings || jsonb_build_array(
      jsonb_build_object(
        'id', v_link_row.id,
        'transfer_id', v_link_row.transfer_id,
        'booking_id', v_link_row.booking_id,
        'booking_code', coalesce(v_booking_code, '—'),
        'allocated_amount', v_link_row.allocated_amount
      )
    );
  end loop;

  return jsonb_build_object(
    'transfer', jsonb_build_object(
      'id', v_transfer.id,
      'property_id', v_transfer.property_id,
      'owner_id', v_transfer.owner_id,
      'amount_transferred', v_transfer.amount_transferred,
      'notes', v_transfer.notes,
      'created_at', v_transfer.created_at,
      'recorded_by', v_transfer.recorded_by,
      'bookings', v_result_bookings
    ),
    'payouts', v_result_payouts
  );
end;
$$;

revoke execute on function public.record_owner_payment(uuid, uuid, numeric, text, jsonb) from public, anon;
grant execute on function public.record_owner_payment(uuid, uuid, numeric, text, jsonb) to authenticated;
