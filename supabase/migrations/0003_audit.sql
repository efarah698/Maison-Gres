-- Maison Gres: tamper-proof audit trail written by the database itself

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (actor_id, actor_email, action, table_name, record_id, before, after)
  values (
    auth.uid(),
    (select email from public.profiles where id = auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(v_row->>'id', ''),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger audit_units        after insert or update or delete on public.units        for each row execute function public.audit_trigger();
create trigger audit_clients      after insert or update or delete on public.clients      for each row execute function public.audit_trigger();
create trigger audit_reservations after insert or update or delete on public.reservations for each row execute function public.audit_trigger();
create trigger audit_payments     after insert or update or delete on public.payments     for each row execute function public.audit_trigger();
create trigger audit_profiles     after insert or update or delete on public.profiles     for each row execute function public.audit_trigger();
create trigger audit_settings     after update on public.settings                         for each row execute function public.audit_trigger();

-- Even a direct SQL session cannot rewrite history.
create or replace function public.audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_immutable();
revoke update, delete, truncate on public.audit_log from authenticated, anon;
