-- 013_remove_booking_verification.sql
-- Removes the booking verification feature (is_verified, verified_at, verified_by)
-- while preserving automatic Day Type resolution and CEO Analytics RPCs.
-- Note: Does NOT alter, drop, rename, or modify the shared public.properties table.

-- ============================================================================
-- 1. Replace Day-Type & Verification Trigger with Day-Type-Only Trigger
-- ============================================================================

drop trigger if exists sync_booking_day_type_and_verification on public.bookings;
drop function if exists public.sync_booking_day_type_and_verification();

create or replace function public.sync_booking_day_type()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.day_type_manual, false) = true and new.day_type_id is not null then
    new.day_type_manual := true;
  else
    new.day_type_manual := false;
    new.day_type_id := public.resolve_auto_day_type_id(new.check_in_date);
  end if;

  return new;
end;
$$;

revoke execute on function public.sync_booking_day_type() from public, anon;
grant execute on function public.sync_booking_day_type() to authenticated;

create or replace trigger sync_booking_day_type
  before insert or update on public.bookings
  for each row
  execute function public.sync_booking_day_type();

-- ============================================================================
-- 2. Update get_ceo_overall_year(p_year int) without Verification Fields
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
      coalesce(sum(pay.amount), 0) as total_paid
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
  summary_agg as (
    select
      count(*) filter (where status = 'confirmed')::int as total_bookings,
      coalesce(sum(num_days) filter (where status = 'confirmed'), 0)::numeric(12,1) as total_stays,
      coalesce(sum(num_days) filter (where status = 'confirmed' and owner_amount is not null), 0)::numeric(12,1) as priced_stays,
      coalesce(sum(customer_amount) filter (where status = 'confirmed'), 0)::numeric(12,2) as total_customer_amount,
      coalesce(sum(owner_amount) filter (where status = 'confirmed' and owner_amount is not null), 0)::numeric(12,2) as total_owner_amount,
      coalesce(sum(extra_expense) filter (where status = 'confirmed'), 0)::numeric(12,2) as total_extra_expense,
      coalesce(
        sum(customer_amount - owner_amount - extra_expense)
          filter (where status = 'confirmed' and owner_amount is not null),
        0
      )::numeric(12,2) as total_profit,
      coalesce(
        sum(customer_amount - owner_amount - extra_expense)
          filter (
            where status = 'confirmed'
              and owner_amount is not null
              and check_in_date >= v_year_start
              and check_in_date <= least(v_year_end, v_today)
          ),
        0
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
      count(*)::int as booking_count,
      coalesce(sum(yb.num_days), 0)::numeric(12,1) as stays,
      count(*) filter (where yb.owner_amount is not null)::int as priced_booking_count,
      coalesce(sum(yb.num_days) filter (where yb.owner_amount is not null), 0)::numeric(12,1) as priced_stays,
      count(*) filter (where yb.owner_amount is null)::int as missing_owner_count,
      coalesce(sum(yb.customer_amount), 0)::numeric(12,2) as customer_amount,
      coalesce(sum(yb.owner_amount) filter (where yb.owner_amount is not null), 0)::numeric(12,2) as owner_amount,
      coalesce(sum(yb.extra_expense), 0)::numeric(12,2) as extra_expense,
      coalesce(
        sum(yb.customer_amount - yb.owner_amount - yb.extra_expense)
          filter (where yb.owner_amount is not null),
        0
      )::numeric(12,2) as profit
    from year_bookings as yb
    where yb.status = 'confirmed'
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
      coalesce(pa.owner_amount, 0)::numeric(12,2) as owner_amount,
      coalesce(pa.extra_expense, 0)::numeric(12,2) as extra_expense,
      coalesce(pa.profit, 0)::numeric(12,2) as profit,
      case
        when coalesce(pa.priced_stays, 0) > 0
          then round(coalesce(pa.profit, 0) / pa.priced_stays, 2)
        else 0::numeric(12,2)
      end as avg_profit_per_stay
    from public.properties as p
    left join public.property_internal as pi on pi.property_id = p.id
    left join public.owners as o on o.id = pi.owner_id
    left join property_agg as pa on pa.property_id = p.id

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

-- ============================================================================
-- 3. Update get_ceo_booking_profit_rows(p_year int default null)
-- ============================================================================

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
      (b.customer_amount - coalesce(pa.total_paid, 0))::numeric(12,2) as pending_balance,
      b.final_amount_medium,
      coalesce(b.extra_expense, 0)::numeric(12,2) as extra_expense,
      b.extra_expense_description,
      op.owner_amount,
      case
        when b.status = 'cancelled' or op.owner_amount is null then null
        else (b.customer_amount - op.owner_amount)::numeric(12,2)
      end as resort_profit,
      case
        when b.status = 'cancelled' or op.owner_amount is null then null
        else (b.customer_amount - op.owner_amount - coalesce(b.extra_expense, 0))::numeric(12,2)
      end as total_profit,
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
        'total_profit', r.total_profit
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

-- ============================================================================
-- 4. Drop Verification Index and Columns from public.bookings
-- ============================================================================

drop index if exists public.bookings_verified_by_idx;

alter table public.bookings
  drop column if exists is_verified,
  drop column if exists verified_at,
  drop column if exists verified_by;
