-- Maison Gres update 3: seasonal / date-based prices per unit, and a per-booking rate.
-- Run once in the Supabase SQL Editor, after 0006. Safe to run again.

-- 1. Price periods. For every night from start_date to end_date (both included)
--    the unit costs nightly_rate instead of its normal rate.
create table if not exists public.unit_rates (
  id uuid primary key default gen_random_uuid(),
  unit_id int not null references public.units(id) on delete cascade,
  label text not null default '',
  start_date date not null,
  end_date date not null,
  nightly_rate numeric(10,2) not null check (nightly_rate >= 0),
  created_at timestamptz not null default now(),
  constraint rate_dates check (end_date >= start_date),
  -- Two periods of the same unit may not cover the same night, so every night has exactly one price.
  constraint no_rate_overlap exclude using gist (
    unit_id with =, daterange(start_date, end_date, '[]') with &&
  )
);
create index if not exists unit_rates_unit_idx on public.unit_rates (unit_id, start_date);

alter table public.unit_rates enable row level security;
-- Prices are money: Viewer does not see them.
drop policy if exists rates_read on public.unit_rates;
drop policy if exists rates_insert on public.unit_rates;
drop policy if exists rates_update on public.unit_rates;
drop policy if exists rates_delete on public.unit_rates;
create policy rates_read on public.unit_rates for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
create policy rates_insert on public.unit_rates for insert to authenticated with check (public.has_role('admin', 'manager'));
create policy rates_update on public.unit_rates for update to authenticated using (public.has_role('admin', 'manager')) with check (public.has_role('admin', 'manager'));
create policy rates_delete on public.unit_rates for delete to authenticated using (public.has_role('admin', 'manager'));
revoke all on public.unit_rates from anon;

drop trigger if exists audit_unit_rates on public.unit_rates;
create trigger audit_unit_rates after insert or update or delete on public.unit_rates
  for each row execute function public.audit_trigger();

-- 2. A special nightly price typed in for one booking (empty = use the unit / season price).
alter table public.reservations
  add column if not exists rate_override numeric(10,2);
do $$ begin
  alter table public.reservations add constraint rate_override_positive check (rate_override is null or rate_override >= 0);
exception when duplicate_object then null; end $$;
