-- 018_cancellation_income_and_refunds.sql
-- Cancellation Income & Refund workflow:
-- 1. Allow payment_type = 'refund' with negative amounts on public.payments
--    (while keeping 'advance' and 'normal' strictly positive).
-- 2. Guard auto_confirm_booking_on_payment() so refunds never auto-confirm pending bookings.
-- 3. Allow CEO record_owner_payment(...) to pay owner amounts on cancelled bookings
--    WITHOUT consuming pre-paid dates meant for active stays.
-- 4. Update CEO Analytics RPCs (get_ceo_overall_year, get_ceo_yearly_comparison,
--    get_ceo_booking_profit_rows) so financially active cancelled bookings contribute
--    net retained income (total_paid), optional owner_amount, and extra_expense to profit
--    without inflating stay counts or triggering false integrity warnings.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Update public.payments constraints to support refunds (negative amounts)
-- ============================================================================

alter table public.payments
  drop constraint if exists payments_payment_type_check;

alter table public.payments
  drop constraint if exists payments_amount_check;

alter table public.payments
  drop constraint if exists payments_amount_by_type_check;

alter table public.payments
  add constraint payments_payment_type_check
  check (payment_type in ('advance', 'normal', 'refund'));

alter table public.payments
  add constraint payments_amount_by_type_check
  check (
    (payment_type = 'refund' and amount < 0)
    or (payment_type in ('advance', 'normal') and amount > 0)
  );

-- ============================================================================
-- 2. Guard auto_confirm_booking_on_payment() against refunds
-- ============================================================================

create or replace function public.auto_confirm_booking_on_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.amount > 0 and new.payment_type <> 'refund' then
    update public.bookings
    set status = 'confirmed'
    where id = new.booking_id
      and status = 'pending';
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 3. Update 6-arg public.record_owner_payment(...) to allow cancelled bookings
--    without consuming owner_prepaid_dates
-- ============================================================================

create or replace function public.record_owner_payment(
  p_property_id uuid,
  p_owner_id uuid,
  p_amount_transferred numeric,
  p_notes text default null,
  p_allocations jsonb default '[]'::jsonb,
  p_prepaid_dates jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_amount_transferred numeric(12,2);
  v_allocations jsonb;
  v_prepaid_dates jsonb;
  v_existing_credit numeric(12,2);
  v_total_allocated numeric(12,2) := 0;
  v_seen_booking_ids uuid[] := array[]::uuid[];
  v_seen_stay_dates date[] := array[]::date[];
  v_item jsonb;
  v_booking_id uuid;
  v_owner_amount numeric(12,2);
  v_booking_property_id uuid;
  v_booking_status text;
  v_booking_check_in date;
  v_booking_num_days numeric;
  v_booking_code text;
  v_stay_dates date[];
  v_stay_date date;
  v_prepaid_notes text;
  v_conflict_code text;
  v_prepaid_covered numeric(12,2);
  v_transfer record;
  v_payout_row record;
  v_link_row record;
  v_prepaid_row record;
  v_matched_row record;
  v_result_bookings jsonb := '[]'::jsonb;
  v_result_payouts jsonb := '[]'::jsonb;
  v_result_prepaid_dates jsonb := '[]'::jsonb;
  v_matched_prepaid_updates jsonb := '[]'::jsonb;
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

  v_prepaid_dates := coalesce(p_prepaid_dates, '[]'::jsonb);
  if jsonb_typeof(v_prepaid_dates) <> 'array' then
    raise exception 'Pre-paid dates must be a JSON array.' using errcode = '22023';
  end if;

  if v_amount_transferred = 0
     and jsonb_array_length(v_allocations) = 0
     and jsonb_array_length(v_prepaid_dates) = 0 then
    raise exception 'Enter a payment amount, select a booking, or add a pre-paid future date.' using errcode = '22023';
  end if;

  -- Serialize concurrent owner payment recordings for the same property
  perform pg_advisory_xact_lock(hashtext('owner_transfer:' || p_property_id::text));

  -- Compute existing unallocated credit (subtract both booking allocations and pre-paid dates)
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
    - coalesce((
      select sum(opd.allocated_amount)
      from public.owner_prepaid_dates as opd
      where opd.property_id = p_property_id
    ), 0)
  )::numeric(12,2)
  into v_existing_credit;

  -- Validate all booking allocation entries before writing anything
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

    if v_booking_status not in ('confirmed', 'cancelled') then
      raise exception 'Only confirmed or cancelled bookings can be included in an owner payment.' using errcode = '22023';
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

  -- Validate all pre-paid future date entries before writing anything
  for v_item in select * from jsonb_array_elements(v_prepaid_dates)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Each pre-paid date entry must be an object.' using errcode = '22023';
    end if;

    begin
      v_stay_date := (v_item ->> 'stay_date')::date;
    exception when invalid_text_representation then
      raise exception 'Invalid stay_date in pre-paid dates.' using errcode = '22023';
    end;

    if v_stay_date is null then
      raise exception 'Pre-paid stay_date cannot be null.' using errcode = '22023';
    end if;

    if v_stay_date = any(v_seen_stay_dates) then
      raise exception 'Duplicate date % in pre-paid dates.', v_stay_date using errcode = '22023';
    end if;
    v_seen_stay_dates := array_append(v_seen_stay_dates, v_stay_date);

    begin
      v_owner_amount := round((v_item ->> 'owner_amount')::numeric, 2);
    exception when invalid_text_representation then
      raise exception 'Invalid owner_amount in pre-paid dates.' using errcode = '22023';
    end;

    if v_owner_amount is null or v_owner_amount < 0 then
      raise exception 'Amount must be 0 or greater for every pre-paid date.' using errcode = '22023';
    end if;

    if exists (
      select 1
      from public.owner_prepaid_dates as opd
      where opd.property_id = p_property_id
        and opd.stay_date = v_stay_date
    ) then
      raise exception 'Date % is already pre-paid for this property.', v_stay_date using errcode = '23505';
    end if;

    select b.booking_code
    into v_conflict_code
    from public.bookings as b
    where b.property_id = p_property_id
      and b.status = 'confirmed'
      and v_stay_date = any(public.get_booking_stay_dates(b.check_in_date, b.num_days))
    limit 1;

    if found then
      raise exception 'Date % already has confirmed booking #% — select that booking instead.', v_stay_date, v_conflict_code using errcode = '23505';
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

  -- Process booking allocations (only confirmed bookings consume overlapping pre-paid dates)
  for v_item in select * from jsonb_array_elements(v_allocations)
  loop
    v_booking_id := (v_item ->> 'booking_id')::uuid;
    v_owner_amount := round((v_item ->> 'owner_amount')::numeric, 2);
    v_prepaid_covered := 0;

    select b.booking_code, b.check_in_date, b.num_days, b.status
    into v_booking_code, v_booking_check_in, v_booking_num_days, v_booking_status
    from public.bookings as b
    where b.id = v_booking_id;

    if v_booking_status = 'confirmed' then
      v_stay_dates := public.get_booking_stay_dates(v_booking_check_in, v_booking_num_days);

      -- Check and consume any unmatched pre-paid dates overlapping this booking
      select coalesce(sum(opd.allocated_amount), 0)::numeric(12,2)
      into v_prepaid_covered
      from public.owner_prepaid_dates as opd
      where opd.property_id = p_property_id
        and opd.stay_date = any(v_stay_dates)
        and opd.matched_booking_id is null;

      if v_prepaid_covered > 0 or exists (
        select 1
        from public.owner_prepaid_dates as opd
        where opd.property_id = p_property_id
          and opd.stay_date = any(v_stay_dates)
          and opd.matched_booking_id is null
      ) then
        for v_matched_row in
          update public.owner_prepaid_dates
          set matched_booking_id = v_booking_id,
              matched_at = now()
          where property_id = p_property_id
            and stay_date = any(v_stay_dates)
            and matched_booking_id is null
          returning id, matched_at
        loop
          v_matched_prepaid_updates := v_matched_prepaid_updates || jsonb_build_array(
            jsonb_build_object(
              'id', v_matched_row.id,
              'booking_id', v_booking_id,
              'booking_code', coalesce(v_booking_code, '—'),
              'matched_at', v_matched_row.matched_at
            )
          );
        end loop;
      end if;
    end if;

    insert into public.owner_payouts (
      booking_id,
      owner_amount,
      payout_status
    )
    values (
      v_booking_id,
      round(v_prepaid_covered + v_owner_amount, 2),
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
        'allocated_amount', v_link_row.allocated_amount,
        'check_in_date', v_booking_check_in
      )
    );
  end loop;

  -- Insert new pre-paid future dates
  for v_item in select * from jsonb_array_elements(v_prepaid_dates)
  loop
    v_stay_date := (v_item ->> 'stay_date')::date;
    v_owner_amount := round((v_item ->> 'owner_amount')::numeric, 2);
    v_prepaid_notes := nullif(trim(coalesce(v_item ->> 'notes', '')), '');

    insert into public.owner_prepaid_dates (
      property_id,
      transfer_id,
      stay_date,
      allocated_amount,
      notes
    )
    values (
      p_property_id,
      v_transfer.id,
      v_stay_date,
      v_owner_amount,
      v_prepaid_notes
    )
    returning
      id,
      property_id,
      transfer_id,
      stay_date,
      allocated_amount,
      matched_booking_id,
      matched_at,
      notes,
      created_at
    into v_prepaid_row;

    v_result_prepaid_dates := v_result_prepaid_dates || jsonb_build_array(
      jsonb_build_object(
        'id', v_prepaid_row.id,
        'property_id', v_prepaid_row.property_id,
        'transfer_id', v_prepaid_row.transfer_id,
        'stay_date', v_prepaid_row.stay_date,
        'allocated_amount', v_prepaid_row.allocated_amount,
        'matched_booking_id', v_prepaid_row.matched_booking_id,
        'matched_booking_code', null,
        'matched_at', v_prepaid_row.matched_at,
        'notes', v_prepaid_row.notes,
        'created_at', v_prepaid_row.created_at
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
      'bookings', v_result_bookings,
      'prepaid_dates', v_result_prepaid_dates
    ),
    'payouts', v_result_payouts,
    'prepaid_dates', v_result_prepaid_dates,
    'matched_prepaid_updates', v_matched_prepaid_updates
  );
end;
$$;

revoke execute on function public.record_owner_payment(uuid, uuid, numeric, text, jsonb, jsonb) from public, anon;
grant execute on function public.record_owner_payment(uuid, uuid, numeric, text, jsonb, jsonb) to authenticated;

-- ============================================================================
-- 4. Update CEO Analytics RPCs for financially active cancelled bookings
-- ============================================================================

create or replace function public.get_ceo_overall_year(p_year int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_current_year int;
  v_year_start date;
  v_year_end date;
  v_days_elapsed int;
  v_summary jsonb;
  v_integrity jsonb;
  v_properties jsonb;
begin
  if not (select public.is_ceo()) then
    raise exception 'CEO access required.' using errcode = '42501';
  end if;

  if p_year is null then
    raise exception 'Year parameter is required.' using errcode = '22023';
  end if;

  v_today := (now() at time zone 'Asia/Dubai')::date;
  v_current_year := extract(year from v_today)::int;
  v_year_start := make_date(p_year, 1, 1);
  v_year_end := make_date(p_year, 12, 31);

  if p_year < v_current_year then
    v_days_elapsed := (v_year_end - v_year_start) + 1;
  elsif p_year = v_current_year then
    v_days_elapsed := (v_today - v_year_start) + 1;
  else
    v_days_elapsed := 0;
  end if;

  with year_bookings as (
    select
      b.id,
      b.property_id,
      b.check_in_date,
      b.check_out_date,
      b.num_days,
      b.customer_amount,
      coalesce(b.extra_expense, 0) as extra_expense,
      b.status,
      op.owner_amount,
      coalesce(sum(pay.amount), 0)::numeric(12,2) as total_paid,
      (
        b.status = 'cancelled'
        and (
          coalesce(sum(pay.amount), 0) <> 0
          or op.owner_amount is not null
          or coalesce(b.extra_expense, 0) > 0
        )
      ) as is_active_cancelled
    from public.bookings as b
    left join public.owner_payouts as op on op.booking_id = b.id
    left join public.payments as pay on pay.booking_id = b.id
    where b.check_in_date >= v_year_start
      and b.check_in_date <= v_year_end
    group by
      b.id,
      b.property_id,
      b.check_in_date,
      b.check_out_date,
      b.num_days,
      b.customer_amount,
      b.extra_expense,
      b.status,
      op.owner_amount
  ),
  unsold_prepaid as (
    select
      opd.property_id,
      opd.allocated_amount
    from public.owner_prepaid_dates as opd
    where opd.matched_booking_id is null
      and opd.stay_date >= v_year_start
      and opd.stay_date <= least(v_year_end, v_today - 1)
  ),
  unsold_total as (
    select coalesce(sum(up.allocated_amount), 0)::numeric(12,2) as unsold_owner_amount
    from unsold_prepaid as up
  ),
  property_unsold_prepaid as (
    select
      up.property_id,
      coalesce(sum(up.allocated_amount), 0)::numeric(12,2) as unsold_owner_amount
    from unsold_prepaid as up
    group by up.property_id
  ),
  summary_agg as (
    select
      count(*) filter (where status = 'confirmed')::int as total_bookings,
      coalesce(sum(num_days) filter (where status = 'confirmed'), 0)::numeric(12,1) as total_stays,
      coalesce(sum(num_days) filter (where status = 'confirmed' and owner_amount is not null), 0)::numeric(12,1) as priced_stays,
      coalesce(
        sum(
          case
            when status = 'confirmed' then customer_amount
            when is_active_cancelled then total_paid
            else 0
          end
        ),
        0
      )::numeric(12,2) as total_customer_amount,
      (
        coalesce(
          sum(owner_amount) filter (
            where (status = 'confirmed' or is_active_cancelled)
              and owner_amount is not null
          ),
          0
        )
        + coalesce((select unsold_owner_amount from unsold_total), 0)
      )::numeric(12,2) as total_owner_amount,
      coalesce(
        sum(extra_expense) filter (where status = 'confirmed' or is_active_cancelled),
        0
      )::numeric(12,2) as total_extra_expense,
      (
        coalesce(
          sum(
            case
              when status = 'confirmed' and owner_amount is not null
                then customer_amount - owner_amount - extra_expense
              when is_active_cancelled
                then total_paid - coalesce(owner_amount, 0) - extra_expense
              else 0
            end
          ),
          0
        )
        - coalesce((select unsold_owner_amount from unsold_total), 0)
      )::numeric(12,2) as total_profit,
      (
        coalesce(
          sum(
            case
              when status = 'confirmed'
                and owner_amount is not null
                and check_in_date >= v_year_start
                and check_in_date <= least(v_year_end, v_today)
                then customer_amount - owner_amount - extra_expense
              when is_active_cancelled
                and check_in_date >= v_year_start
                and check_in_date <= least(v_year_end, v_today)
                then total_paid - coalesce(owner_amount, 0) - extra_expense
              else 0
            end
          ),
          0
        )
        - coalesce((select unsold_owner_amount from unsold_total), 0)
      )::numeric(12,2) as ytd_profit
    from year_bookings
  ),
  integrity_agg as (
    select
      count(*) filter (where status = 'confirmed' and owner_amount is null)::int as missing_owner_amount_count,
      count(*) filter (
        where status = 'confirmed'
          and check_out_date < v_today
          and (customer_amount - total_paid) > 0
      )::int as completed_unpaid_balance_count,
      count(*) filter (
        where status = 'pending'
          and total_paid = 0
      )::int as pending_no_advance_count
    from year_bookings
  ),
  property_agg as (
    select
      yb.property_id,
      count(*) filter (where yb.status = 'confirmed')::int as booking_count,
      coalesce(sum(yb.num_days) filter (where yb.status = 'confirmed'), 0)::numeric(12,1) as stays,
      count(*) filter (where yb.status = 'confirmed' and yb.owner_amount is not null)::int as priced_booking_count,
      coalesce(sum(yb.num_days) filter (where yb.status = 'confirmed' and yb.owner_amount is not null), 0)::numeric(12,1) as priced_stays,
      count(*) filter (where yb.status = 'confirmed' and yb.owner_amount is null)::int as missing_owner_count,
      coalesce(
        sum(
          case
            when yb.status = 'confirmed' then yb.customer_amount
            else yb.total_paid
          end
        ),
        0
      )::numeric(12,2) as customer_amount,
      coalesce(sum(yb.owner_amount) filter (where yb.owner_amount is not null), 0)::numeric(12,2) as owner_amount,
      coalesce(sum(yb.extra_expense), 0)::numeric(12,2) as extra_expense,
      coalesce(
        sum(
          case
            when yb.status = 'confirmed' and yb.owner_amount is not null
              then yb.customer_amount - yb.owner_amount - yb.extra_expense
            when yb.is_active_cancelled
              then yb.total_paid - coalesce(yb.owner_amount, 0) - yb.extra_expense
            else 0
          end
        ),
        0
      )::numeric(12,2) as profit
    from year_bookings as yb
    where yb.status = 'confirmed'
       or yb.is_active_cancelled
    group by yb.property_id
  ),
  property_rows as (
    select
      p.id as property_id,
      p.name as property_name,
      p.property_code,
      p.is_active,
      coalesce(o.name, nullif(trim(pi.owner_name), '')) as owner_name,
      coalesce(pa.booking_count, 0) as booking_count,
      coalesce(pa.stays, 0)::numeric(12,1) as stays,
      coalesce(pa.priced_booking_count, 0) as priced_booking_count,
      coalesce(pa.priced_stays, 0)::numeric(12,1) as priced_stays,
      coalesce(pa.missing_owner_count, 0) as missing_owner_count,
      coalesce(pa.customer_amount, 0)::numeric(12,2) as customer_amount,
      (coalesce(pa.owner_amount, 0) + coalesce(pup.unsold_owner_amount, 0))::numeric(12,2) as owner_amount,
      coalesce(pa.extra_expense, 0)::numeric(12,2) as extra_expense,
      (coalesce(pa.profit, 0) - coalesce(pup.unsold_owner_amount, 0))::numeric(12,2) as profit,
      case
        when coalesce(pa.priced_stays, 0) > 0
          then round((coalesce(pa.profit, 0) - coalesce(pup.unsold_owner_amount, 0)) / pa.priced_stays, 2)
        else 0::numeric(12,2)
      end as avg_profit_per_stay
    from public.properties as p
    left join public.property_internal as pi on pi.property_id = p.id
    left join public.owners as o on o.id = pi.owner_id
    left join property_agg as pa on pa.property_id = p.id
    left join property_unsold_prepaid as pup on pup.property_id = p.id

    union all

    select
      null::uuid as property_id,
      'Deleted / Unassigned Property'::text as property_name,
      null::text as property_code,
      false as is_active,
      null::text as owner_name,
      pa.booking_count,
      pa.stays,
      pa.priced_booking_count,
      pa.priced_stays,
      pa.missing_owner_count,
      pa.customer_amount,
      pa.owner_amount,
      pa.extra_expense,
      pa.profit,
      case
        when pa.priced_stays > 0
          then round(pa.profit / pa.priced_stays, 2)
        else 0::numeric(12,2)
      end as avg_profit_per_stay
    from property_agg as pa
    where pa.property_id is null
  )
  select
    (
      select jsonb_build_object(
        'year', p_year,
        'as_of_date', v_today,
        'days_elapsed', v_days_elapsed,
        'total_bookings', sa.total_bookings,
        'total_stays', sa.total_stays,
        'priced_stays', sa.priced_stays,
        'total_customer_amount', sa.total_customer_amount,
        'total_owner_amount', sa.total_owner_amount,
        'total_extra_expense', sa.total_extra_expense,
        'total_profit', sa.total_profit,
        'ytd_profit', sa.ytd_profit,
        'daily_profit', case
          when v_days_elapsed > 0 then round(sa.ytd_profit / v_days_elapsed, 2)
          else 0::numeric(12,2)
        end,
        'avg_profit_per_stay', case
          when sa.priced_stays > 0 then round(sa.total_profit / sa.priced_stays, 2)
          else 0::numeric(12,2)
        end
      )
      from summary_agg as sa
    ),
    (
      select jsonb_build_object(
        'missing_owner_amount_count', ia.missing_owner_amount_count,
        'completed_unpaid_balance_count', ia.completed_unpaid_balance_count,
        'pending_no_advance_count', ia.pending_no_advance_count,
        'has_issues', (
          ia.missing_owner_amount_count > 0
          or ia.completed_unpaid_balance_count > 0
        )
      )
      from integrity_agg as ia
    ),
    (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'property_id', pr.property_id,
            'property_name', pr.property_name,
            'property_code', pr.property_code,
            'is_active', pr.is_active,
            'owner_name', pr.owner_name,
            'booking_count', pr.booking_count,
            'stays', pr.stays,
            'priced_booking_count', pr.priced_booking_count,
            'priced_stays', pr.priced_stays,
            'missing_owner_count', pr.missing_owner_count,
            'customer_amount', pr.customer_amount,
            'owner_amount', pr.owner_amount,
            'extra_expense', pr.extra_expense,
            'profit', pr.profit,
            'avg_profit_per_stay', pr.avg_profit_per_stay
          )
          order by pr.profit desc, pr.booking_count desc, pr.property_name asc
        ),
        '[]'::jsonb
      )
      from property_rows as pr
    )
  into v_summary, v_integrity, v_properties;

  return jsonb_build_object(
    'summary', v_summary,
    'integrity', v_integrity,
    'properties', v_properties
  );
end;
$$;

revoke execute on function public.get_ceo_overall_year(int) from public, anon;
grant execute on function public.get_ceo_overall_year(int) to authenticated;

create or replace function public.get_ceo_yearly_comparison(p_years int[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_current_year int;
  v_current_month int;
  v_years int[];
  v_all_calc_years int[];
  v_months jsonb;
  v_yearly_totals jsonb;
begin
  if not (select public.is_ceo()) then
    raise exception 'CEO access required.' using errcode = '42501';
  end if;

  v_today := (now() at time zone 'Asia/Dubai')::date;
  v_current_year := extract(year from v_today)::int;
  v_current_month := extract(month from v_today)::int;

  if p_years is not null and coalesce(array_length(p_years, 1), 0) > 0 then
    select array_agg(distinct y order by y asc)
    into v_years
    from unnest(p_years) as y
    where y is not null;
  end if;

  if v_years is null or coalesce(array_length(v_years, 1), 0) = 0 then
    select array_agg(y order by y asc)
    into v_years
    from (
      select distinct extract(year from b.check_in_date)::int as y
      from public.bookings as b
      union
      select distinct extract(year from opd.stay_date)::int as y
      from public.owner_prepaid_dates as opd
      union
      select v_current_year as y
      union
      select 2027 as y
    ) as years_union;
  end if;

  select array_agg(distinct cy order by cy asc)
  into v_all_calc_years
  from (
    select y as cy from unnest(v_years) as y
    union
    select (y - 1) as cy from unnest(v_years) as y
  ) as calc_years;

  with month_grid as (
    select
      y as year,
      m as month,
      make_date(y, m, 1) as month_start,
      (make_date(y, m, 1) + interval '1 month - 1 day')::date as month_end,
      extract(day from (make_date(y, m, 1) + interval '1 month - 1 day')::date)::int as days_in_month,
      case
        when y < v_current_year or (y = v_current_year and m < v_current_month)
          then extract(day from (make_date(y, m, 1) + interval '1 month - 1 day')::date)::int
        when y = v_current_year and m = v_current_month
          then extract(day from v_today)::int
        else 0
      end as elapsed_days
    from unnest(v_all_calc_years) as y
    cross join generate_series(1, 12) as m
  ),
  payment_agg as (
    select
      p.booking_id,
      coalesce(sum(p.amount), 0)::numeric(12,2) as total_paid
    from public.payments as p
    group by p.booking_id
  ),
  financial_bookings as (
    select
      extract(year from b.check_in_date)::int as year,
      extract(month from b.check_in_date)::int as month,
      b.check_in_date,
      b.status,
      b.num_days,
      b.customer_amount,
      coalesce(b.extra_expense, 0) as extra_expense,
      op.owner_amount,
      coalesce(pa.total_paid, 0)::numeric(12,2) as total_paid,
      (
        b.status = 'cancelled'
        and (
          coalesce(pa.total_paid, 0) <> 0
          or op.owner_amount is not null
          or coalesce(b.extra_expense, 0) > 0
        )
      ) as is_active_cancelled
    from public.bookings as b
    left join public.owner_payouts as op on op.booking_id = b.id
    left join payment_agg as pa on pa.booking_id = b.id
    where extract(year from b.check_in_date)::int = any(v_all_calc_years)
      and (
        b.status = 'confirmed'
        or (
          b.status = 'cancelled'
          and (
            coalesce(pa.total_paid, 0) <> 0
            or op.owner_amount is not null
            or coalesce(b.extra_expense, 0) > 0
          )
        )
      )
  ),
  unsold_prepaid as (
    select
      extract(year from opd.stay_date)::int as year,
      extract(month from opd.stay_date)::int as month,
      coalesce(sum(opd.allocated_amount), 0)::numeric(12,2) as unsold_owner_amount
    from public.owner_prepaid_dates as opd
    where opd.matched_booking_id is null
      and opd.stay_date < v_today
      and extract(year from opd.stay_date)::int = any(v_all_calc_years)
    group by
      extract(year from opd.stay_date)::int,
      extract(month from opd.stay_date)::int
  ),
  monthly_agg as (
    select
      mg.year,
      mg.month,
      mg.days_in_month,
      mg.elapsed_days,
      count(fb.check_in_date) filter (where fb.status = 'confirmed')::int as bookings_count,
      count(fb.check_in_date) filter (where fb.status = 'confirmed' and fb.owner_amount is not null)::int as priced_bookings_count,
      count(fb.check_in_date) filter (where fb.status = 'confirmed' and fb.owner_amount is null)::int as missing_owner_count,
      count(fb.check_in_date) filter (where fb.is_active_cancelled)::int as cancelled_financial_count,
      coalesce(sum(fb.num_days) filter (where fb.status = 'confirmed'), 0)::numeric(12,1) as stays,
      coalesce(
        sum(
          case
            when fb.status = 'confirmed' then fb.customer_amount
            when fb.is_active_cancelled then fb.total_paid
            else 0
          end
        ),
        0
      )::numeric(12,2) as customer_amount,
      (
        coalesce(sum(fb.owner_amount) filter (where fb.owner_amount is not null), 0)
        + coalesce(max(up.unsold_owner_amount), 0)
      )::numeric(12,2) as owner_amount,
      coalesce(sum(fb.extra_expense), 0)::numeric(12,2) as extra_expense,
      (
        coalesce(
          sum(
            case
              when fb.status = 'confirmed' and fb.owner_amount is not null
                then fb.customer_amount - fb.owner_amount - fb.extra_expense
              when fb.is_active_cancelled
                then fb.total_paid - coalesce(fb.owner_amount, 0) - fb.extra_expense
              else 0
            end
          ),
          0
        )
        - coalesce(max(up.unsold_owner_amount), 0)
      )::numeric(12,2) as profit,
      (
        coalesce(
          sum(
            case
              when fb.status = 'confirmed' and fb.owner_amount is not null and fb.check_in_date <= v_today
                then fb.customer_amount - fb.owner_amount - fb.extra_expense
              when fb.is_active_cancelled and fb.check_in_date <= v_today
                then fb.total_paid - coalesce(fb.owner_amount, 0) - fb.extra_expense
              else 0
            end
          ),
          0
        )
        - coalesce(max(up.unsold_owner_amount), 0)
      )::numeric(12,2) as mtd_profit,
      coalesce(max(up.unsold_owner_amount), 0)::numeric(12,2) as unsold_owner_amount
    from month_grid as mg
    left join financial_bookings as fb
      on fb.year = mg.year
     and fb.month = mg.month
    left join unsold_prepaid as up
      on up.year = mg.year
     and up.month = mg.month
    group by mg.year, mg.month, mg.days_in_month, mg.elapsed_days
  ),
  monthly_with_yoy as (
    select
      cur.year,
      cur.month,
      cur.bookings_count,
      cur.priced_bookings_count,
      cur.missing_owner_count,
      cur.stays,
      cur.customer_amount,
      cur.owner_amount,
      cur.extra_expense,
      cur.profit,
      cur.mtd_profit,
      cur.days_in_month,
      cur.elapsed_days,
      case
        when cur.elapsed_days > 0 then round(cur.mtd_profit / cur.elapsed_days, 2)
        else 0::numeric(12,2)
      end as daily_profit,
      case
        when cur.elapsed_days = 0
          and cur.bookings_count = 0
          and cur.cancelled_financial_count = 0
          and cur.unsold_owner_amount = 0
          then null
        when (
          prev.priced_bookings_count > 0
          or prev.cancelled_financial_count > 0
          or prev.unsold_owner_amount > 0
        ) and prev.profit <> 0
          then round(((cur.profit - prev.profit) / abs(prev.profit)) * 100, 1)
        else null
      end as yoy_profit_pct,
      case
        when cur.elapsed_days = 0 and cur.bookings_count = 0 then null
        when prev.stays > 0
          then round(((cur.stays - prev.stays) / prev.stays) * 100, 1)
        else null
      end as yoy_stays_pct
    from monthly_agg as cur
    left join monthly_agg as prev
      on prev.year = cur.year - 1
     and prev.month = cur.month
  ),
  yearly_agg as (
    select
      y as year,
      case
        when y < v_current_year then (make_date(y, 12, 31) - make_date(y, 1, 1)) + 1
        when y = v_current_year then (v_today - make_date(y, 1, 1)) + 1
        else 0
      end as days_elapsed,
      coalesce(sum(ma.bookings_count), 0)::int as bookings_count,
      coalesce(sum(ma.priced_bookings_count), 0)::int as priced_bookings_count,
      coalesce(sum(ma.cancelled_financial_count), 0)::int as cancelled_financial_count,
      coalesce(sum(ma.unsold_owner_amount), 0)::numeric(12,2) as unsold_owner_amount,
      coalesce(sum(ma.stays), 0)::numeric(12,1) as stays,
      coalesce(sum(ma.profit), 0)::numeric(12,2) as profit,
      coalesce(sum(ma.mtd_profit), 0)::numeric(12,2) as ytd_profit
    from unnest(v_all_calc_years) as y
    left join monthly_agg as ma on ma.year = y
    group by y
  ),
  yearly_with_yoy as (
    select
      cur.year,
      cur.bookings_count,
      cur.stays,
      cur.profit,
      cur.ytd_profit,
      cur.days_elapsed,
      case
        when cur.days_elapsed > 0 then round(cur.ytd_profit / cur.days_elapsed, 2)
        else 0::numeric(12,2)
      end as daily_profit,
      case
        when cur.days_elapsed = 0
          and cur.bookings_count = 0
          and cur.cancelled_financial_count = 0
          and cur.unsold_owner_amount = 0
          then null
        when (
          prev.priced_bookings_count > 0
          or prev.cancelled_financial_count > 0
          or prev.unsold_owner_amount > 0
        ) and prev.profit <> 0
          then round(((cur.profit - prev.profit) / abs(prev.profit)) * 100, 1)
        else null
      end as yoy_profit_pct,
      case
        when cur.days_elapsed = 0 and cur.bookings_count = 0 then null
        when prev.stays > 0
          then round(((cur.stays - prev.stays) / prev.stays) * 100, 1)
        else null
      end as yoy_stays_pct
    from yearly_agg as cur
    left join yearly_agg as prev on prev.year = cur.year - 1
  )
  select
    (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'year', m.year,
            'month', m.month,
            'bookings_count', m.bookings_count,
            'priced_bookings_count', m.priced_bookings_count,
            'missing_owner_count', m.missing_owner_count,
            'stays', m.stays,
            'customer_amount', m.customer_amount,
            'owner_amount', m.owner_amount,
            'extra_expense', m.extra_expense,
            'profit', m.profit,
            'mtd_profit', m.mtd_profit,
            'days_in_month', m.days_in_month,
            'elapsed_days', m.elapsed_days,
            'daily_profit', m.daily_profit,
            'yoy_profit_pct', m.yoy_profit_pct,
            'yoy_stays_pct', m.yoy_stays_pct
          )
          order by m.year asc, m.month asc
        ),
        '[]'::jsonb
      )
      from monthly_with_yoy as m
      where m.year = any(v_years)
    ),
    (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'year', yt.year,
            'bookings_count', yt.bookings_count,
            'stays', yt.stays,
            'profit', yt.profit,
            'ytd_profit', yt.ytd_profit,
            'days_elapsed', yt.days_elapsed,
            'daily_profit', yt.daily_profit,
            'yoy_profit_pct', yt.yoy_profit_pct,
            'yoy_stays_pct', yt.yoy_stays_pct
          )
          order by yt.year asc
        ),
        '[]'::jsonb
      )
      from yearly_with_yoy as yt
      where yt.year = any(v_years)
    )
  into v_months, v_yearly_totals;

  return jsonb_build_object(
    'as_of_date', v_today,
    'years', to_jsonb(v_years),
    'months', v_months,
    'yearly_totals', v_yearly_totals
  );
end;
$$;

revoke execute on function public.get_ceo_yearly_comparison(int[]) from public, anon;
grant execute on function public.get_ceo_yearly_comparison(int[]) to authenticated;

create or replace function public.get_ceo_booking_profit_rows(p_year int default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not (select public.is_ceo()) then
    raise exception 'CEO access required.' using errcode = '42501';
  end if;

  with payment_agg as (
    select
      p.booking_id,
      coalesce(sum(p.amount) filter (where p.payment_type = 'advance'), 0)::numeric(12,2) as advance_paid,
      coalesce(sum(p.amount), 0)::numeric(12,2) as total_paid
    from public.payments as p
    group by p.booking_id
  ),
  booking_rows as (
    select
      b.id,
      b.booking_code,
      b.check_in_date,
      b.check_out_date,
      b.num_days,
      b.num_persons,
      b.status,
      b.property_id,
      prop.name as property_name,
      prop.property_code,
      pi.owner_id,
      coalesce(o.name, nullif(trim(pi.owner_name), '')) as owner_name,
      c.guest_name,
      c.company_name,
      c.phone,
      b.day_type_id,
      dt.name as day_type_name,
      b.day_type_manual,
      b.customer_amount,
      coalesce(pa.advance_paid, 0)::numeric(12,2) as advance_paid,
      coalesce(pa.total_paid, 0)::numeric(12,2) as total_paid,
      case
        when b.status = 'cancelled' then 0::numeric(12,2)
        else (b.customer_amount - coalesce(pa.total_paid, 0))::numeric(12,2)
      end as pending_balance,
      b.final_amount_medium,
      coalesce(b.extra_expense, 0)::numeric(12,2) as extra_expense,
      b.extra_expense_description,
      op.owner_amount,
      case
        when b.status = 'cancelled' then
          case
            when coalesce(pa.total_paid, 0) <> 0
              or op.owner_amount is not null
              or coalesce(b.extra_expense, 0) > 0
              then (coalesce(pa.total_paid, 0) - coalesce(op.owner_amount, 0))::numeric(12,2)
            else null
          end
        when op.owner_amount is null then null
        else (b.customer_amount - op.owner_amount)::numeric(12,2)
      end as resort_profit,
      case
        when b.status = 'cancelled' then
          case
            when coalesce(pa.total_paid, 0) <> 0
              or op.owner_amount is not null
              or coalesce(b.extra_expense, 0) > 0
              then (coalesce(pa.total_paid, 0) - coalesce(op.owner_amount, 0) - coalesce(b.extra_expense, 0))::numeric(12,2)
            else null
          end
        when op.owner_amount is null then null
        else (b.customer_amount - op.owner_amount - coalesce(b.extra_expense, 0))::numeric(12,2)
      end as total_profit,
      b.is_verified,
      b.verified_at,
      b.created_at
    from public.bookings as b
    left join public.properties as prop on prop.id = b.property_id
    left join public.property_internal as pi on pi.property_id = b.property_id
    left join public.owners as o on o.id = pi.owner_id
    left join public.customers as c on c.id = b.customer_id
    left join public.day_types as dt on dt.id = b.day_type_id
    left join public.owner_payouts as op on op.booking_id = b.id
    left join payment_agg as pa on pa.booking_id = b.id
    where p_year is null
       or (
         b.check_in_date >= make_date(p_year, 1, 1)
         and b.check_in_date <= make_date(p_year, 12, 31)
       )
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'booking_code', r.booking_code,
        'check_in_date', r.check_in_date,
        'check_out_date', r.check_out_date,
        'num_days', r.num_days,
        'num_persons', r.num_persons,
        'status', r.status,
        'property_id', r.property_id,
        'property_name', r.property_name,
        'property_code', r.property_code,
        'owner_id', r.owner_id,
        'owner_name', r.owner_name,
        'guest_name', r.guest_name,
        'company_name', r.company_name,
        'phone', r.phone,
        'day_type_id', r.day_type_id,
        'day_type_name', r.day_type_name,
        'day_type_manual', r.day_type_manual,
        'customer_amount', r.customer_amount,
        'advance_paid', r.advance_paid,
        'total_paid', r.total_paid,
        'pending_balance', r.pending_balance,
        'final_amount_medium', r.final_amount_medium,
        'extra_expense', r.extra_expense,
        'extra_expense_description', r.extra_expense_description,
        'owner_amount', r.owner_amount,
        'resort_profit', r.resort_profit,
        'total_profit', r.total_profit,
        'is_verified', r.is_verified,
        'verified_at', r.verified_at
      )
      order by r.check_in_date desc, r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_rows
  from booking_rows as r;

  return v_rows;
end;
$$;

revoke execute on function public.get_ceo_booking_profit_rows(int) from public, anon;
grant execute on function public.get_ceo_booking_profit_rows(int) to authenticated;
