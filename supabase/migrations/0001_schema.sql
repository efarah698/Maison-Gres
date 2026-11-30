-- Maison Gres: tables and constraints
create extension if not exists btree_gist with schema extensions;

create type public.app_role as enum ('admin', 'manager', 'auditor', 'viewer');
create type public.res_status as enum ('tentative', 'confirmed', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role public.app_role not null default 'viewer',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  resort_name text not null default 'Maison Gres',
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$')
);

create table public.units (
  id int primary key,
  name text not null,
  description text not null default '',
  capacity int not null default 2 check (capacity > 0),
  nightly_rate numeric(10,2) not null default 0 check (nightly_rate >= 0),
  active boolean not null default true
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) > 0),
  phone text not null default '',
  email text not null default '',
  id_number text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index clients_name_idx on public.clients (lower(full_name));

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  unit_id int not null references public.units(id),
  client_id uuid not null references public.clients(id) on delete restrict,
  check_in date not null,
  check_out date not null,
  guests int not null default 1 check (guests > 0),
  total_amount numeric(10,2) not null default 0 check (total_amount >= 0),
  status public.res_status not null default 'confirmed',
  notes text not null default '',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint valid_dates check (check_out > check_in),
  -- The database itself refuses double bookings. check_out is exclusive, so back-to-back stays are allowed.
  constraint no_overlap exclude using gist (
    unit_id with =, daterange(check_in, check_out, '[)') with &&
  ) where (status <> 'cancelled')
);
create index reservations_dates_idx on public.reservations (check_in, check_out);
create index reservations_client_idx on public.reservations (client_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  amount numeric(10,2) not null check (amount <> 0), -- negative = refund
  method text not null default 'cash',
  paid_at date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index payments_res_idx on public.payments (reservation_id);

-- One secret calendar-feed token per user. 64 hex chars (~244 random bits).
create table public.calendar_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_email text,
  action text not null,
  table_name text not null,
  record_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
