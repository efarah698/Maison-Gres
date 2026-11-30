-- Maison Gres: roles, Row Level Security, availability function
-- Security lives HERE. The UI hiding buttons is a convenience, not protection.

create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role()::text = any(roles), false)
$$;

-- Every new auth user gets a profile. Default role is the weakest one.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Never lock yourself out: the last active IT Admin cannot be demoted or deactivated.
create or replace function public.protect_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.active and (new.role <> 'admin' or not new.active)
     and not exists (select 1 from public.profiles where role = 'admin' and active and id <> old.id) then
    raise exception 'Cannot remove the last active IT Admin';
  end if;
  if new.email <> old.email or new.id <> old.id then
    raise exception 'Email and id are managed by authentication';
  end if;
  return new;
end $$;
create trigger profiles_protect_last_admin before update on public.profiles
  for each row execute function public.protect_last_admin();

alter table public.profiles        enable row level security;
alter table public.settings        enable row level security;
alter table public.units           enable row level security;
alter table public.clients         enable row level security;
alter table public.reservations    enable row level security;
alter table public.payments        enable row level security;
alter table public.calendar_tokens enable row level security;
alter table public.audit_log       enable row level security;

-- profiles
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_role('admin', 'auditor'));
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- settings & units: everyone signed in reads, admin writes
create policy settings_read on public.settings for select to authenticated using (public.my_role() is not null);
create policy settings_write on public.settings for update to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));
create policy units_read on public.units for select to authenticated using (public.my_role() is not null);
create policy units_insert on public.units for insert to authenticated with check (public.has_role('admin'));
create policy units_update on public.units for update to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));

-- clients: personal data. Viewer gets nothing.
create policy clients_read on public.clients for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
create policy clients_insert on public.clients for insert to authenticated with check (public.has_role('admin', 'manager'));
create policy clients_update on public.clients for update to authenticated using (public.has_role('admin', 'manager')) with check (public.has_role('admin', 'manager'));
create policy clients_delete on public.clients for delete to authenticated using (public.has_role('admin'));

-- reservations: managers cancel (status update); only admin hard-deletes
create policy res_read on public.reservations for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
create policy res_insert on public.reservations for insert to authenticated with check (public.has_role('admin', 'manager'));
create policy res_update on public.reservations for update to authenticated using (public.has_role('admin', 'manager')) with check (public.has_role('admin', 'manager'));
create policy res_delete on public.reservations for delete to authenticated using (public.has_role('admin'));

-- payments
create policy pay_read on public.payments for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
create policy pay_insert on public.payments for insert to authenticated with check (public.has_role('admin', 'manager'));
create policy pay_update on public.payments for update to authenticated using (public.has_role('admin', 'manager')) with check (public.has_role('admin', 'manager'));
create policy pay_delete on public.payments for delete to authenticated using (public.has_role('admin', 'manager'));

-- calendar tokens: each user manages only their own
create policy tok_own_read on public.calendar_tokens for select to authenticated using (user_id = auth.uid() and public.my_role() is not null);
create policy tok_own_insert on public.calendar_tokens for insert to authenticated with check (user_id = auth.uid() and public.my_role() is not null);
create policy tok_own_delete on public.calendar_tokens for delete to authenticated using (user_id = auth.uid());

-- audit log: read-only for admin & auditor; no insert/update/delete policies at all
create policy audit_read on public.audit_log for select to authenticated using (public.has_role('admin', 'auditor'));

-- anon (not signed in) gets nothing anywhere
revoke all on all tables in schema public from anon;

-- Availability for every role (Viewer included): dates only, no client, no money.
create or replace function public.get_availability(p_from date, p_to date)
returns table (id uuid, unit_id int, check_in date, check_out date, status public.res_status)
language sql stable security definer set search_path = public as $$
  select r.id, r.unit_id, r.check_in, r.check_out, r.status
  from public.reservations r
  where public.my_role() is not null
    and r.status <> 'cancelled'
    and r.check_out >= p_from and r.check_in <= p_to
  order by r.check_in
$$;
revoke execute on function public.get_availability(date, date) from anon, public;
grant execute on function public.get_availability(date, date) to authenticated;
