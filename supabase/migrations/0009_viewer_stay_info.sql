-- Maison Gres update 6: breakfast and staff note on bookings; Viewers see them, but no price at all.
-- Run once in the Supabase SQL Editor, after 0008. Safe to run again.

-- 1. Two new fields on each booking.
--    staff_note is READ BY VIEWERS. The existing "notes" column stays private (Admin, Manager, Auditor).
alter table public.reservations
  add column if not exists breakfast boolean not null default false,
  add column if not exists staff_note text not null default '';
do $$ begin
  alter table public.reservations add constraint staff_note_length check (length(staff_note) <= 500);
exception when duplicate_object then null; end $$;

-- 2. What every role may see about a stay: dates, number of guests, breakfast, staff note.
--    No client, no private notes, no money. (The return type changes, so drop and recreate.)
drop function if exists public.get_availability(date, date);
create function public.get_availability(p_from date, p_to date)
returns table (id uuid, unit_id int, check_in date, check_out date, status public.res_status, guests int, breakfast boolean, staff_note text)
language sql stable security definer set search_path = public as $$
  select r.id, r.unit_id, r.check_in, r.check_out, r.status, r.guests, r.breakfast, r.staff_note
  from public.reservations r
  where public.my_role() is not null
    and r.status <> 'cancelled'
    and r.check_out >= p_from and r.check_in <= p_to
  order by r.check_in
$$;
revoke execute on function public.get_availability(date, date) from anon, public;
grant execute on function public.get_availability(date, date) to authenticated;

-- 3. Viewers can no longer read the units and settings tables (they hold nightly_rate and extra_bed_rate).
drop policy if exists units_read on public.units;
create policy units_read on public.units for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));

-- They get these price-free versions instead.
create or replace function public.get_units_basic()
returns table (id int, name text, description text, capacity int, active boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.name, u.description, u.capacity, u.active from public.units u
  where public.my_role() is not null order by u.id
$$;
revoke execute on function public.get_units_basic() from anon, public;
grant execute on function public.get_units_basic() to authenticated;

create or replace function public.get_resort_name() returns text
language sql stable security definer set search_path = public as $$
  select s.resort_name from public.settings s where s.id = 1 and public.my_role() is not null
$$;
revoke execute on function public.get_resort_name() from anon, public;
grant execute on function public.get_resort_name() to authenticated;
