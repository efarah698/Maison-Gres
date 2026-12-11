-- Maison Gres update 3: the manager types a price per night on each booking.
-- Run once in the Supabase SQL Editor, after 0006. Safe to run again,
-- and safe whether or not the earlier draft of this file (with season prices) was already run.

-- A special nightly price typed in for one booking (empty = the unit's usual price).
alter table public.reservations
  add column if not exists rate_override numeric(10,2);
do $$ begin
  alter table public.reservations add constraint rate_override_positive check (rate_override is null or rate_override >= 0);
exception when duplicate_object then null; end $$;

-- Season prices were dropped. Remove the table if the earlier draft created it.
-- (Anything that was in it stays visible in the audit log.)
drop table if exists public.unit_rates cascade;
