-- Add Clause 5 (parental responsibility for children) as version 2 of booking_terms_templates.
-- Preserves version 1 intact for any previously signed booking snapshots.

do $$
begin
  if not exists (
    select 1
    from public.booking_terms_templates
    where version = 2
  ) then
    update public.booking_terms_templates
    set is_active = false
    where is_active = true;

    insert into public.booking_terms_templates (version, title, clauses, is_active)
    values (
      2,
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
        ),
        jsonb_build_object(
          'number', 5,
          'text', 'Parents and guardians are fully responsible for the supervision and safety of their children at all times throughout the stay, including around swimming pools, play areas, and all farm facilities.'
        )
      ),
      true
    );
  end if;
end $$;
