-- Maison Gres update 4: IT Admin can delete a client (e.g. test records).
-- Run once in the Supabase SQL Editor, after 0007. Safe to run again.
--
-- A client with bookings is refused unless p_with_bookings = true, in which case their
-- bookings, payments and sent-message log are deleted too, all in one go.
-- Every deleted row is still written to the audit log by the existing triggers.
create or replace function public.delete_client(p_client uuid, p_with_bookings boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_role('admin') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  select count(*) into n from public.reservations where client_id = p_client;
  if n > 0 and not p_with_bookings then
    raise exception 'This client has % booking(s). Tick "also delete their bookings" to delete them too.', n;
  end if;
  delete from public.reservations where client_id = p_client;  -- payments and guest_messages follow (on delete cascade)
  delete from public.clients where id = p_client;
  if not found then raise exception 'Client not found'; end if;
end $$;
revoke execute on function public.delete_client(uuid, boolean) from anon, public;
grant execute on function public.delete_client(uuid, boolean) to authenticated;
