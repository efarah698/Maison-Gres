-- Maison Gres: check-in / check-out and guest messages (WhatsApp)
-- Run once in the Supabase SQL Editor, after 0001-0004.

alter table public.reservations
  add column if not exists checked_in_at timestamptz,
  add column if not exists checked_out_at timestamptz;
alter table public.reservations
  add constraint checkout_after_checkin check (checked_out_at is null or checked_in_at is not null);

alter table public.settings
  add column if not exists country_code text not null default '961' check (country_code ~ '^[0-9]{1,4}$'),
  add column if not exists welcome_template text not null default
    'Welcome to {resort}, {first_name}! You are in {unit} until {checkout}. If you need anything at all, just reply to this message. Enjoy your stay.',
  add column if not exists goodbye_template text not null default
    'Thank you for staying with us at {resort}, {first_name}. It was a pleasure having you. We hope to welcome you back soon. Safe travels!';

-- Every message sent to a guest, whatever the channel. Today: 'whatsapp_link' (opens WhatsApp with the text ready).
-- Later an automatic sender (WhatsApp Business Cloud API) can write rows with channel 'whatsapp_api' and a status.
create table if not exists public.guest_messages (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  kind text not null check (kind in ('welcome', 'goodbye', 'other')),
  channel text not null default 'whatsapp_link' check (channel in ('whatsapp_link', 'whatsapp_api')),
  to_phone text not null,
  body text not null,
  status text not null default 'opened' check (status in ('opened', 'queued', 'sent', 'delivered', 'failed')),
  error text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists guest_messages_res_idx on public.guest_messages (reservation_id);

alter table public.guest_messages enable row level security;
create policy msg_read on public.guest_messages for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
create policy msg_insert on public.guest_messages for insert to authenticated with check (public.has_role('admin', 'manager'));
revoke all on public.guest_messages from anon;

create trigger audit_guest_messages after insert or update or delete on public.guest_messages
  for each row execute function public.audit_trigger();
