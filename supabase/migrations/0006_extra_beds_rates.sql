-- Maison Gres update 2: extra beds on bookings, manager can change nightly rates.
-- Run once in the Supabase SQL Editor, after 0005. Safe to run again.

-- 1. Extra beds per reservation (0 = none). Charged per bed, per night.
alter table public.reservations
  add column if not exists extra_beds int not null default 0;
do $$ begin
  alter table public.reservations add constraint extra_beds_range check (extra_beds between 0 and 6);
exception when duplicate_object then null; end $$;

-- 2. Price of one extra bed for one night, in the resort currency. Admin edits it in Settings.
alter table public.settings
  add column if not exists extra_bed_rate numeric(10,2) not null default 25;
do $$ begin
  alter table public.settings add constraint extra_bed_rate_positive check (extra_bed_rate >= 0);
exception when duplicate_object then null; end $$;

-- 3. Managers may change a unit's nightly rate, and only that.
-- Names, capacity and active/inactive stay IT Admin only (units_update policy is unchanged).
-- Existing bookings keep the total they were saved with; the new rate applies to new bookings.
create or replace function public.set_unit_rate(p_unit int, p_rate numeric)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'manager') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if p_rate is null or p_rate < 0 then
    raise exception 'Rate must be 0 or more.';
  end if;
  update public.units set nightly_rate = round(p_rate, 2) where id = p_unit;
  if not found then raise exception 'Unit % not found', p_unit; end if;
end $$;
revoke execute on function public.set_unit_rate(int, numeric) from anon, public;
grant execute on function public.set_unit_rate(int, numeric) to authenticated;
