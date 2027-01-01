-- Maison Gres Update 7: paste ALL of this into Supabase SQL Editor and click Run once. Safe to run again.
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
-- Maison Gres update 7: Staff role, daily checklists with photo proof, and monitoring.
-- Run once in the Supabase SQL Editor, after 0009. Safe to run again (your edited checklists are kept).
--
-- How it works: task_templates says WHAT must be checked and WHEN. The tasks of a given day are worked out
-- from the templates and the bookings, so nothing has to run in the background. task_checks stores only
-- what staff did. A due task with no check is "missed".

-- 1. New role. Compared as text everywhere below, because a new enum value can't be used in the
--    same transaction that adds it.
alter type public.app_role add value if not exists 'staff';

alter table public.profiles
  add column if not exists teams text[] not null default '{}',
  add column if not exists shared_login boolean not null default false; -- one phone per team: ask who did it
do $$ begin
  alter table public.profiles add constraint teams_known check (teams <@ array['housekeeping','maintenance','reception','kitchen']);
exception when duplicate_object then null; end $$;

-- 2. The phone calendar feed shows names and amounts, so Staff can't have one.
drop policy if exists tok_own_insert on public.calendar_tokens;
create policy tok_own_insert on public.calendar_tokens for insert to authenticated
  with check (user_id = auth.uid() and public.has_role('admin', 'manager', 'auditor', 'viewer'));
create or replace function public.drop_staff_feed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role::text = 'staff' then delete from public.calendar_tokens where user_id = new.id; end if;
  return new;
end $$;
drop trigger if exists profiles_drop_staff_feed on public.profiles;
create trigger profiles_drop_staff_feed after update on public.profiles
  for each row execute function public.drop_staff_feed();

-- 3. The resort's working day. It ends at 4 AM Beirut time, so a kitchen closing at 1 AM still counts for that evening.
create or replace function public.resort_day(p_at timestamptz) returns date
language sql stable set search_path = public as $$ select ((p_at at time zone 'Asia/Beirut') - interval '4 hours')::date $$;

-- 4. Tables
create table if not exists public.task_templates (
  id int generated by default as identity primary key,
  team text not null check (team in ('housekeeping','maintenance','reception','kitchen')),
  title text not null check (length(trim(title)) between 1 and 120),
  title_ar text not null default '' check (length(title_ar) <= 120),
  -- daily, weekly: once for the whole site. checkout, arrival, stay: once per unit, from the bookings.
  frequency text not null check (frequency in ('daily','weekly','checkout','arrival','stay')),
  weekday int not null default 1 check (weekday between 0 and 6),      -- weekly only. 0 = Sunday
  months int[] check (months <@ array[1,2,3,4,5,6,7,8,9,10,11,12]),    -- null = all year
  photo_required boolean not null default false,
  asks_level boolean not null default false,                            -- asks for a 0-100% reading (mezout, water)
  sort int not null default 100,
  active boolean not null default true,
  starts_on date not null default public.resort_day(now())
);

create table if not exists public.task_checks (
  id uuid primary key default gen_random_uuid(),
  template_id int not null references public.task_templates(id) on delete restrict,
  unit_id int references public.units(id),
  due date not null,
  status text not null check (status in ('done','problem')),
  note text not null default '' check (length(note) <= 500),
  level int check (level between 0 and 100),
  photo_path text unique,
  done_by uuid references auth.users(id) on delete set null,
  done_by_name text not null,
  done_at timestamptz not null default now()
);
create unique index if not exists task_checks_one on public.task_checks (template_id, (coalesce(unit_id, 0)), due);
create index if not exists task_checks_due_idx on public.task_checks (due);

-- A schedule change applies from today on. Otherwise it would invent "missed" tasks in the past.
create or replace function public.task_schedule_changed() returns trigger language plpgsql set search_path = public as $$
begin
  if (new.frequency, new.weekday, new.months, new.active) is distinct from (old.frequency, old.weekday, old.months, old.active) then
    new.starts_on := public.resort_day(now());
  end if;
  return new;
end $$;
drop trigger if exists task_templates_schedule on public.task_templates;
create trigger task_templates_schedule before update on public.task_templates
  for each row execute function public.task_schedule_changed();

drop trigger if exists audit_task_templates on public.task_templates;
create trigger audit_task_templates after insert or update or delete on public.task_templates
  for each row execute function public.audit_trigger();
-- First ticks are already recorded in the table itself. Log only what changes or removes one.
drop trigger if exists audit_task_checks on public.task_checks;
create trigger audit_task_checks after update or delete on public.task_checks
  for each row execute function public.audit_trigger();

-- 5. Access. Staff read and write only through the functions below.
alter table public.task_templates enable row level security;
alter table public.task_checks enable row level security;
revoke all on public.task_templates, public.task_checks from anon;
drop policy if exists tt_read on public.task_templates;
create policy tt_read on public.task_templates for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
drop policy if exists tt_insert on public.task_templates;
create policy tt_insert on public.task_templates for insert to authenticated with check (public.has_role('admin', 'manager'));
drop policy if exists tt_update on public.task_templates;
create policy tt_update on public.task_templates for update to authenticated using (public.has_role('admin', 'manager')) with check (public.has_role('admin', 'manager'));
drop policy if exists tc_read on public.task_checks;
create policy tc_read on public.task_checks for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));

-- 6. What is due. Internal: not callable from the app.
create or replace function public.due_tasks(p_from date, p_to date)
returns table (template_id int, unit_id int, due date)
language sql stable security definer set search_path = public as $$
  with d as (select g::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g),
  t as (
    select tt.*, d.day from public.task_templates tt cross join d
    where tt.active and d.day >= tt.starts_on
      and (tt.months is null or extract(month from d.day)::int = any(tt.months))
  )
  select t.id, null::int, t.day from t
  where t.frequency = 'daily' or (t.frequency = 'weekly' and extract(dow from t.day)::int = t.weekday)
  union
  select t.id, r.unit_id, t.day from t
  join public.reservations r on (r.status::text = 'confirmed' or (r.status::text <> 'cancelled' and r.checked_in_at is not null))
    and ((t.frequency = 'checkout' and r.check_out = t.day)
      or (t.frequency = 'arrival' and r.check_in = t.day)
      or (t.frequency = 'stay' and r.check_in < t.day and t.day < r.check_out))
  join public.units u on u.id = r.unit_id and u.active
$$;
revoke execute on function public.due_tasks(date, date) from public, anon, authenticated;

-- Daily tasks close with the day. The others can still be done up to 6 days late.
create or replace function public.task_open_until(p_frequency text, p_due date) returns date
language sql immutable as $$ select case when p_frequency in ('daily', 'stay') then p_due else p_due + 6 end $$;

-- 7. The task list. Staff: their own teams, the last week only. Admin, Manager, Auditor: everything.
drop function if exists public.get_tasks(date, date);
create function public.get_tasks(p_from date, p_to date)
returns table (template_id int, team text, title text, title_ar text, frequency text, unit_id int, unit_name text, due date,
  photo_required boolean, asks_level boolean, sort int, state text, note text, level int, photo_path text, done_by_name text, done_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_today date := public.resort_day(now());
  v_staff boolean := public.has_role('staff');
  v_teams text[];
begin
  if not public.has_role('admin', 'manager', 'auditor', 'staff') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if v_staff then
    select p.teams into v_teams from public.profiles p where p.id = auth.uid();
    p_from := greatest(p_from, v_today - 6);
  end if;
  p_to := least(p_to, v_today);
  p_from := greatest(p_from, p_to - 100);
  return query
  with due as (
    select x.template_id, x.unit_id, x.due from public.due_tasks(p_from, p_to) x
    union -- finished work stays visible even if the booking or the checklist changed since
    select c.template_id, c.unit_id, c.due from public.task_checks c where c.due between p_from and p_to
  )
  select t.id, t.team, t.title, t.title_ar, t.frequency, d.unit_id, u.name, d.due, t.photo_required, t.asks_level, t.sort,
    case
      when c.status = 'problem' then 'problem'
      when c.status = 'done' and public.resort_day(c.done_at) > d.due then 'done_late'
      when c.status = 'done' then 'done'
      when d.due = v_today then 'todo'
      when public.task_open_until(t.frequency, d.due) >= v_today then 'late'
      else 'missed' end,
    coalesce(c.note, ''), c.level, c.photo_path, c.done_by_name, c.done_at
  from due d
  join public.task_templates t on t.id = d.template_id
  left join public.units u on u.id = d.unit_id
  left join public.task_checks c on c.template_id = d.template_id and c.unit_id is not distinct from d.unit_id and c.due = d.due
  where not v_staff or t.team = any(v_teams)
  order by d.due desc, d.unit_id nulls first, t.sort, t.id;
end $$;
revoke execute on function public.get_tasks(date, date) from anon, public;
grant execute on function public.get_tasks(date, date) to authenticated;

-- 8. Private photo storage: JPEG only, 1 MB at most (the app shrinks photos to about 0.2 MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-photos', 'task-photos', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists task_photos_insert on storage.objects;
create policy task_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'task-photos' and public.has_role('staff', 'admin', 'manager') and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists task_photos_read on storage.objects;
create policy task_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'task-photos' and (public.has_role('admin', 'manager', 'auditor')
    or (public.has_role('staff') and (storage.foldername(name))[1] = auth.uid()::text)));
drop policy if exists task_photos_delete on storage.objects;
create policy task_photos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'task-photos' and public.has_role('admin', 'manager'));

-- 9. Tick a task or report a problem. The time and the login are set here, not by the phone.
create or replace function public.complete_task(p_template int, p_unit int, p_due date, p_status text,
  p_note text default '', p_level int default null, p_photo text default null, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me public.profiles;
  t public.task_templates;
  v_boss boolean := public.has_role('admin', 'manager');
  v_today date := public.resort_day(now());
  v_name text;
begin
  if not public.has_role('admin', 'manager', 'staff') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  select * into v_me from public.profiles where id = auth.uid();
  select * into t from public.task_templates where id = p_template;
  if not found or (not v_boss and not t.team = any(v_me.teams)) then
    raise exception 'This task is not on your list.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('done', 'problem') then raise exception 'Unknown status'; end if;
  if not exists (select 1 from public.due_tasks(p_due, p_due) x where x.template_id = p_template and x.unit_id is not distinct from p_unit)
     and not exists (select 1 from public.task_checks c where c.template_id = p_template and c.unit_id is not distinct from p_unit and c.due = p_due) then
    raise exception 'This task is not on the list any more. Refresh the page.';
  end if;
  if p_due > v_today then raise exception 'This task is not due yet.'; end if;

  v_name := coalesce(nullif(trim(v_me.full_name), ''), v_me.email);
  if not v_boss then
    if public.task_open_until(t.frequency, p_due) < v_today then raise exception 'Too late: this task is closed.'; end if;
    if v_me.shared_login then
      if coalesce(trim(p_name), '') = '' then raise exception 'Write your name first.'; end if;
      v_name := left(trim(p_name), 60) || ' (' || v_name || ')';
    end if;
    if p_status = 'done' and t.photo_required and p_photo is null then raise exception 'A photo is required.'; end if;
    if p_status = 'done' and t.asks_level and p_level is null then raise exception 'Write the level (0 to 100).'; end if;
  end if;
  if p_status = 'problem' and coalesce(trim(p_note), '') = '' then raise exception 'Describe the problem.'; end if;
  -- The photo must have been uploaded just now, by this login. Reusing one is refused by the unique column.
  if p_photo is not null and not exists (
    select 1 from storage.objects o where o.bucket_id = 'task-photos' and o.name = p_photo
      and split_part(p_photo, '/', 1) = auth.uid()::text and o.created_at > now() - interval '1 hour') then
    raise exception 'The photo did not arrive. Take it again.';
  end if;

  -- A finished task is final for staff. A reported problem can still be turned into "done".
  insert into public.task_checks as c (template_id, unit_id, due, status, note, level, photo_path, done_by, done_by_name)
  values (p_template, p_unit, p_due, p_status, coalesce(trim(p_note), ''), p_level, p_photo, auth.uid(), v_name)
  on conflict (template_id, (coalesce(unit_id, 0)), due) do update set
    status = excluded.status, note = coalesce(nullif(excluded.note, ''), c.note), level = coalesce(excluded.level, c.level),
    photo_path = coalesce(excluded.photo_path, c.photo_path), done_by = excluded.done_by, done_by_name = excluded.done_by_name, done_at = now()
  where c.status = 'problem';
  if not found then raise exception 'This task is already done.'; end if;
end $$;
revoke execute on function public.complete_task(int, int, date, text, text, int, text, text) from anon, public;
grant execute on function public.complete_task(int, int, date, text, text, int, text, text) to authenticated;

-- 10. Manager not satisfied: put the task back on the list. The removed tick stays in the audit log.
create or replace function public.reopen_task(p_template int, p_unit int, p_due date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'manager') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  delete from public.task_checks where template_id = p_template and unit_id is not distinct from p_unit and due = p_due;
  if not found then raise exception 'This task was not ticked.'; end if;
end $$;
revoke execute on function public.reopen_task(int, int, date) from anon, public;
grant execute on function public.reopen_task(int, int, date) to authenticated;

-- 11. Photos are kept 90 days to stay inside the free storage. The app deletes the files, then calls this,
--     which clears the link only where the file is really gone.
create or replace function public.forget_old_photos() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'manager') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  update public.task_checks c set photo_path = null
  where c.photo_path is not null and c.due < public.resort_day(now()) - 90
    and not exists (select 1 from storage.objects o where o.bucket_id = 'task-photos' and o.name = c.photo_path);
end $$;
revoke execute on function public.forget_old_photos() from anon, public;
grant execute on function public.forget_old_photos() to authenticated;

-- 12. Reception welcomes guests, so it sees their names. Names only, today's stays only.
--     No phone, no price, no private notes, and nothing at all for the other teams.
create or replace function public.get_guest_names()
returns table (reservation_id uuid, guest_name text)
language sql stable security definer set search_path = public as $$
  select r.id, c.full_name
  from public.reservations r join public.clients c on c.id = r.client_id
  where public.has_role('staff')
    and exists (select 1 from public.profiles p where p.id = auth.uid() and 'reception' = any(p.teams))
    and r.status::text = 'confirmed'
    and public.resort_day(now()) between r.check_in and r.check_out
$$;
revoke execute on function public.get_guest_names() from anon, public;
grant execute on function public.get_guest_names() to authenticated;

-- 13. Starting checklists. Edit them in the app: Staff > Checklists. Added only if there are none yet.
insert into public.task_templates (team, title, title_ar, frequency, weekday, months, photo_required, asks_level, sort)
select * from (values
  ('housekeeping', 'Toilets and bathrooms cleaned', 'تنظيف الحمامات والتواليت', 'checkout', 1, null::int[], false, false, 10),
  ('housekeeping', 'Bedrooms: sheets changed, beds made', 'غرف النوم: تغيير الشراشف وترتيب الأسرّة', 'checkout', 1, null, false, false, 20),
  ('housekeeping', 'Floors, kitchen and bins', 'الأرض والمطبخ والنفايات', 'checkout', 1, null, false, false, 30),
  ('housekeeping', 'Unit ready (photo)', 'الوحدة جاهزة (صورة)', 'checkout', 1, null, true, false, 40),
  ('housekeeping', 'Toilets and bathrooms checked', 'فحص الحمامات والتواليت', 'stay', 1, null, false, false, 50),
  ('housekeeping', 'Bedrooms tidied', 'ترتيب غرف النوم', 'stay', 1, null, false, false, 60),
  ('housekeeping', 'Firewood for the fireplace', 'حطب للشمينيه', 'arrival', 1, array[11,12,1,2,3], false, false, 70),
  ('housekeeping', 'Firewood refilled', 'تعبئة الحطب', 'stay', 1, array[11,12,1,2,3], false, false, 80),
  ('maintenance', 'Mezout level (photo of the gauge)', 'مستوى المازوت (صورة العدّاد)', 'weekly', 1, null, true, true, 10),
  ('maintenance', 'Water tank level (photo)', 'مستوى خزان المياه (صورة)', 'weekly', 1, null, true, true, 15),
  ('maintenance', 'Pools check', 'فحص المسابح', 'daily', 1, array[5,6,7,8,9,10], true, false, 20),
  ('maintenance', 'Pools check (winter)', 'فحص المسابح (شتاء)', 'weekly', 1, array[11,12,1,2,3,4], true, false, 30),
  ('maintenance', 'Gardens watered', 'سقاية الجناين', 'daily', 1, array[6,7,8,9], false, false, 40),
  ('reception', 'Keys and welcome ready for today''s arrivals', 'تجهيز المفاتيح والاستقبال لوصول اليوم', 'daily', 1, null, false, false, 10),
  ('reception', 'Keys collected from departures', 'استلام المفاتيح من المغادرين', 'daily', 1, null, false, false, 20),
  ('kitchen', 'Breakfast served', 'تقديم الفطور', 'daily', 1, null, false, false, 10),
  ('kitchen', 'Fridges checked', 'فحص البرادات', 'daily', 1, null, false, false, 20),
  ('kitchen', 'Kitchen cleaned at closing (photo)', 'تنظيف المطبخ عند الإقفال (صورة)', 'daily', 1, null, true, false, 30)
) v
where not exists (select 1 from public.task_templates);
-- Maison Gres update 7, part 2: second check by reception or manager, problem log, places, alerts,
-- and what reception sees about today's guests.
-- Run once in the Supabase SQL Editor, after 0010. Safe to run again.

-- 1. Places that are not units (public restroom, lobby...). Empty = a general task of the team.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'task_templates' and column_name = 'place') then
    alter table public.task_templates
      add column place text not null default '' check (length(place) <= 60),
      add column place_ar text not null default '' check (length(place_ar) <= 60);
    insert into public.task_templates (team, place, place_ar, title, title_ar, frequency, photo_required, sort) values
      ('housekeeping', 'Public restroom', 'الحمام العام', 'Toilets and sinks cleaned', 'تنظيف التواليت والمغاسل', 'daily', false, 110),
      ('housekeeping', 'Public restroom', 'الحمام العام', 'Paper and soap refilled', 'تعبئة الورق والصابون', 'daily', false, 120),
      ('housekeeping', 'Public restroom', 'الحمام العام', 'Restroom ready (photo)', 'الحمام جاهز (صورة)', 'daily', true, 130);
    update public.task_templates set title = 'Gardens and plants watered', title_ar = 'سقاية الجناين والزرع' where title = 'Gardens watered';
  end if;
end $$;

-- Breakfast is answered Yes or No for each unit that has it. Runs once.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'task_checks' and column_name = 'answer') then
    alter table public.task_checks add column answer boolean;
    alter table public.task_templates drop constraint if exists task_templates_frequency_check;
    alter table public.task_templates add constraint task_templates_frequency_check
      check (frequency in ('daily','weekly','checkout','arrival','stay') or (frequency = 'breakfast' and team = 'kitchen'));
    update public.task_templates set frequency = 'breakfast' where team = 'kitchen' and title = 'Breakfast served';
    update public.task_templates set active = false where team = 'kitchen' and title = 'Fridges checked';
    delete from public.task_templates t where team = 'kitchen' and title = 'Fridges checked'
      and not exists (select 1 from public.task_checks c where c.template_id = t.id);
  end if;
end $$;

-- What is due, as in 0010, plus breakfast: guests who slept here last night, so departures count and today's arrivals don't.
create or replace function public.due_tasks(p_from date, p_to date)
returns table (template_id int, unit_id int, due date)
language sql stable security definer set search_path = public as $$
  with d as (select g::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g),
  t as (
    select tt.*, d.day from public.task_templates tt cross join d
    where tt.active and d.day >= tt.starts_on
      and (tt.months is null or extract(month from d.day)::int = any(tt.months))
  )
  select t.id, null::int, t.day from t
  where t.frequency = 'daily' or (t.frequency = 'weekly' and extract(dow from t.day)::int = t.weekday)
  union
  select t.id, r.unit_id, t.day from t
  join public.reservations r on (r.status::text = 'confirmed' or (r.status::text <> 'cancelled' and r.checked_in_at is not null))
    and ((t.frequency = 'checkout' and r.check_out = t.day)
      or (t.frequency = 'arrival' and r.check_in = t.day)
      or (t.frequency = 'stay' and r.check_in < t.day and t.day < r.check_out)
      or (t.frequency = 'breakfast' and r.breakfast and r.check_in < t.day and t.day <= r.check_out))
  join public.units u on u.id = r.unit_id and u.active
$$;
create or replace function public.task_open_until(p_frequency text, p_due date) returns date
language sql immutable as $$ select case when p_frequency in ('daily', 'stay', 'breakfast') then p_due else p_due + 6 end $$;

-- 2. Problems get their own log: a task can be done and still have a problem to fix.
create table if not exists public.problems (
  id uuid primary key default gen_random_uuid(),
  template_id int references public.task_templates(id) on delete set null,
  unit_id int references public.units(id),
  place text not null default '' check (length(place) <= 60),
  description text not null check (length(trim(description)) between 1 and 500),
  photo_path text unique,
  reported_by uuid references auth.users(id) on delete set null,
  reported_by_name text not null,
  created_at timestamptz not null default now(),
  -- open -> solved (maintenance) -> confirmed (reception or manager)
  status text not null default 'open' check (status in ('open', 'solved', 'confirmed')),
  solved_by uuid references auth.users(id) on delete set null,
  solved_by_name text,
  solved_at timestamptz,
  solved_note text not null default '' check (length(solved_note) <= 500),
  solved_photo_path text unique,
  confirmed_by_name text,
  confirmed_at timestamptz,
  reopened int not null default 0,
  reopen_note text not null default '' check (length(reopen_note) <= 500)
);
create index if not exists problems_created_idx on public.problems (created_at desc);
drop trigger if exists audit_problems on public.problems;
create trigger audit_problems after insert or update or delete on public.problems for each row execute function public.audit_trigger();

-- 3. Second check on finished work. 'redo' = sent back to the team with a reason.
alter table public.task_checks
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_by_name text,
  add column if not exists approved_at timestamptz;
-- Problems noted with part 1 move to the log
insert into public.problems (template_id, unit_id, description, photo_path, reported_by, reported_by_name, created_at)
  select template_id, unit_id, note, photo_path, done_by, done_by_name, done_at from public.task_checks where status = 'problem';
delete from public.task_checks where status = 'problem';
alter table public.task_checks drop constraint if exists task_checks_status_check;
alter table public.task_checks add constraint task_checks_status_check check (status in ('done', 'redo'));

-- 4. Alerts: shown in the app, and sent to phones by the "push" Edge Function.
create table if not exists public.alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  ref text not null default '',
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz
);
create index if not exists alerts_user_idx on public.alerts (user_id, created_at desc);
create table if not exists public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) <= 1000),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default now()
);
create table if not exists public.push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_jwk jsonb not null);

alter table public.problems enable row level security;
alter table public.alerts enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_keys enable row level security;
revoke all on public.problems, public.alerts, public.push_subscriptions, public.push_keys from anon, authenticated;
grant select on public.problems, public.alerts, public.task_checks to authenticated;
grant select, insert, update on public.task_templates to authenticated;
grant all on public.alerts, public.push_subscriptions, public.push_keys to service_role;
drop policy if exists problems_read on public.problems;
create policy problems_read on public.problems for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
drop policy if exists alerts_own on public.alerts;
create policy alerts_own on public.alerts for select to authenticated using (user_id = auth.uid() and public.my_role() is not null);

-- 5. Helpers. Internal unless granted.
create or replace function public.in_team(variadic p_teams text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role::text = 'staff' and teams && p_teams)
$$;

-- Who stays when is for the kitchen and reception. Cleaning gets only the notes per unit, maintenance nothing.
create or replace function public.get_availability(p_from date, p_to date)
returns table (id uuid, unit_id int, check_in date, check_out date, status public.res_status, guests int, breakfast boolean, staff_note text)
language sql stable security definer set search_path = public as $$
  select r.id, r.unit_id, r.check_in, r.check_out, r.status, r.guests, r.breakfast, r.staff_note
  from public.reservations r
  where public.my_role() is not null
    and (not public.has_role('staff') or public.in_team('kitchen', 'reception'))
    and r.status <> 'cancelled'
    and r.check_out >= p_from and r.check_in <= p_to
  order by r.check_in
$$;
create or replace function public.get_unit_notes()
returns table (unit_id int, unit_name text, extra_beds int, note text)
language sql stable security definer set search_path = public as $$
  select r.unit_id, u.name, r.extra_beds, r.staff_note
  from public.reservations r join public.units u on u.id = r.unit_id
  where public.in_team('housekeeping') and r.status::text = 'confirmed'
    -- not the guests leaving today: the unit is prepared for the next ones
    and r.check_in <= public.resort_day(now()) and public.resort_day(now()) < r.check_out
    and (r.extra_beds > 0 or trim(r.staff_note) <> '')
  order by r.unit_id
$$;

-- Reception checks the work, maintenance fixes what is photographed: both may open task photos.
drop policy if exists task_photos_read on storage.objects;
create policy task_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'task-photos' and (public.has_role('admin', 'manager', 'auditor') or public.in_team('reception', 'maintenance')
    or (public.has_role('staff') and (storage.foldername(name))[1] = auth.uid()::text)));

create or replace function public.actor_name(p_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v public.profiles; n text;
begin
  select * into v from public.profiles where id = auth.uid();
  n := coalesce(nullif(trim(v.full_name), ''), v.email);
  if v.role::text = 'staff' and v.shared_login then
    if coalesce(trim(p_name), '') = '' then raise exception 'Write your name first.'; end if;
    n := left(trim(p_name), 60) || ' (' || n || ')';
  end if;
  return n;
end $$;

-- The photo must have been uploaded just now, by this login.
create or replace function public.need_fresh_photo(p_photo text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_photo is not null and not exists (
    select 1 from storage.objects o where o.bucket_id = 'task-photos' and o.name = p_photo
      and split_part(p_photo, '/', 1) = auth.uid()::text and o.created_at > now() - interval '1 hour') then
    raise exception 'The photo did not arrive. Take it again.';
  end if;
end $$;

create or replace function public.send_alert(p_roles text[], p_teams text[], p_ref text, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.alerts where created_at < now() - interval '60 days';
  insert into public.alerts (user_id, ref, title, body)
  select p.id, p_ref, left(p_title, 150), left(p_body, 300) from public.profiles p
  where p.active and p.id is distinct from auth.uid()
    and (p.role::text = any(p_roles) or (p.role::text = 'staff' and p.teams && p_teams));
end $$;

-- Work is approved as one piece: a whole unit or place for the day. A general task is its own piece.
create or replace function public.work_rows(p_template int, p_unit int, p_due date)
returns table (template_id int, status text, approved_at timestamptz, done_by uuid, ref text, label text, team text)
language sql stable security definer set search_path = public as $$
  with me as (select * from public.task_templates where id = p_template),
  m as (
    select x.template_id, x.unit_id from public.due_tasks(p_due, p_due) x
    union select c.template_id, c.unit_id from public.task_checks c where c.due = p_due
  )
  select m.template_id, c.status, c.approved_at, c.done_by,
    concat_ws('|', 'work', me.team, coalesce(p_unit::text, nullif(me.place, ''), 't' || me.id), p_due),
    coalesce((select u.name from public.units u where u.id = p_unit), nullif(me.place, ''), me.title), me.team
  from me join m on m.unit_id is not distinct from p_unit
  join public.task_templates t on t.id = m.template_id and t.team = me.team
    and (p_unit is not null or (me.place <> '' and t.place = me.place) or t.id = me.id)
  left join public.task_checks c on c.template_id = m.template_id and c.unit_id is not distinct from m.unit_id and c.due = p_due
$$;

-- 6. The task list again, with places and approvals. Reception also gets cleaning and maintenance, to check them.
drop function if exists public.get_tasks(date, date);
create function public.get_tasks(p_from date, p_to date)
returns table (template_id int, team text, place text, place_ar text, title text, title_ar text, frequency text, unit_id int, unit_name text, due date,
  photo_required boolean, asks_level boolean, sort int, state text, note text, level int, photo_path text, done_by_name text, done_at timestamptz,
  done_by_me boolean, approved_by_name text, approved_at timestamptz, answer boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_today date := public.resort_day(now());
  v_staff boolean := public.has_role('staff');
  v_teams text[];
begin
  if not public.has_role('admin', 'manager', 'auditor', 'staff') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if v_staff then
    select p.teams into v_teams from public.profiles p where p.id = auth.uid();
    if 'reception' = any(v_teams) then v_teams := v_teams || array['housekeeping', 'maintenance']; end if;
    p_from := greatest(p_from, v_today - 6);
  end if;
  p_to := least(p_to, v_today);
  p_from := greatest(p_from, p_to - 100);
  return query
  with due as (
    select x.template_id, x.unit_id, x.due from public.due_tasks(p_from, p_to) x
    union -- finished work stays visible even if the booking or the checklist changed since
    select c.template_id, c.unit_id, c.due from public.task_checks c where c.due between p_from and p_to
  )
  select t.id, t.team, t.place, t.place_ar, t.title, t.title_ar, t.frequency, d.unit_id, u.name, d.due, t.photo_required, t.asks_level, t.sort,
    case
      when c.status = 'redo' then case when d.due + 6 >= v_today then 'redo' else 'missed' end
      when c.status = 'done' and public.resort_day(c.done_at) > d.due then 'done_late'
      when c.status = 'done' then 'done'
      when d.due = v_today then 'todo'
      when public.task_open_until(t.frequency, d.due) >= v_today then 'late'
      else 'missed' end,
    coalesce(c.note, ''), c.level, c.photo_path, c.done_by_name, c.done_at, coalesce(c.done_by = auth.uid(), false), c.approved_by_name, c.approved_at, c.answer
  from due d
  join public.task_templates t on t.id = d.template_id
  left join public.units u on u.id = d.unit_id
  left join public.task_checks c on c.template_id = d.template_id and c.unit_id is not distinct from d.unit_id and c.due = d.due
  where not v_staff or t.team = any(v_teams)
  order by d.due desc, d.unit_id nulls first, t.sort, t.id;
end $$;

-- 7. Tick a task. The last tick of a unit or place alerts reception and the manager.
--    Work ticked by a manager or admin counts as approved. Admins get every alert a manager gets.
drop function if exists public.complete_task(int, int, date, text, text, int, text, text);
drop function if exists public.complete_task(int, int, date, text, int, text, text);
drop function if exists public.reopen_task(int, int, date);
create or replace function public.complete_task(p_template int, p_unit int, p_due date,
  p_note text default '', p_level int default null, p_photo text default null, p_name text default null, p_answer boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  t public.task_templates;
  v_boss boolean := public.has_role('admin', 'manager');
  v_today date := public.resort_day(now());
  v_name text;
  v_redo boolean;
  g record;
begin
  if not public.has_role('admin', 'manager', 'staff') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  select * into t from public.task_templates where id = p_template;
  if not found or not (v_boss or public.in_team(t.team)) then
    raise exception 'This task is not on your list.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('work' || t.team || p_due)); -- two people ticking the last two tasks at once
  v_redo := exists (select 1 from public.task_checks c where c.template_id = p_template and c.unit_id is not distinct from p_unit and c.due = p_due and c.status = 'redo');
  if p_due > v_today then raise exception 'This task is not due yet.'; end if;
  if not v_redo and not exists (select 1 from public.due_tasks(p_due, p_due) x where x.template_id = p_template and x.unit_id is not distinct from p_unit)
     and not exists (select 1 from public.task_checks c where c.template_id = p_template and c.unit_id is not distinct from p_unit and c.due = p_due) then
    raise exception 'This task is not on the list any more. Refresh the page.';
  end if;
  v_name := public.actor_name(p_name);
  if t.frequency = 'breakfast' and p_answer is null then raise exception 'Answer yes or no.'; end if;
  if not v_boss then
    if (case when v_redo then p_due + 6 else public.task_open_until(t.frequency, p_due) end) < v_today then raise exception 'Too late: this task is closed.'; end if;
    if t.photo_required and p_photo is null and p_answer is distinct from false then raise exception 'A photo is required.'; end if;
    if t.asks_level and p_level is null then raise exception 'Write the level (0 to 100).'; end if;
  end if;
  perform public.need_fresh_photo(p_photo);

  insert into public.task_checks as c (template_id, unit_id, due, status, note, level, photo_path, answer, done_by, done_by_name, approved_by, approved_by_name, approved_at)
  values (p_template, p_unit, p_due, 'done', coalesce(trim(p_note), ''), p_level, p_photo, case when t.frequency = 'breakfast' then p_answer end, auth.uid(), v_name,
    case when v_boss then auth.uid() end, case when v_boss then v_name end, case when v_boss then now() end)
  on conflict (template_id, (coalesce(unit_id, 0)), due) do update set
    status = 'done', note = excluded.note, level = coalesce(excluded.level, c.level), photo_path = coalesce(excluded.photo_path, c.photo_path),
    answer = excluded.answer, done_by = excluded.done_by, done_by_name = excluded.done_by_name, done_at = now(),
    approved_by = excluded.approved_by, approved_by_name = excluded.approved_by_name, approved_at = excluded.approved_at
  where c.status = 'redo' or (t.frequency = 'breakfast' and p_due = v_today); -- a wrong Yes or No can be changed the same day
  if not found then raise exception 'This task is already done.'; end if;

  if t.team in ('housekeeping', 'maintenance') then
    select max(w.ref) as ref, max(w.label) as label, bool_and(w.status is not distinct from 'done') as finished, bool_and(w.approved_at is not null) as approved
      into g from public.work_rows(p_template, p_unit, p_due) w;
    if g.finished and not g.approved then
      perform public.send_alert(array['manager', 'admin'], array['reception'], g.ref,
        g.label || case when t.team = 'housekeeping' then ': cleaning finished' else ': maintenance done' end, 'By ' || v_name || '. Please check and approve.');
    end if;
  end if;
end $$;

-- 8. The second check. One approval is enough: reception, manager or admin.
create or replace function public.approve_work(p_template int, p_unit int, p_due date, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g record; v_boss boolean := public.has_role('admin', 'manager'); v_name text;
begin
  if not (v_boss or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('work' || (select team from public.task_templates where id = p_template) || p_due));
  select max(w.ref) as ref, max(w.label) as label, max(w.team) as team, count(*) as n, bool_and(w.status is not distinct from 'done') as finished,
    bool_and(w.approved_at is not null) as approved, bool_or(w.done_by = auth.uid() and w.approved_at is null) as mine
    into g from public.work_rows(p_template, p_unit, p_due) w;
  if g.n = 0 or g.team not in ('housekeeping', 'maintenance') then raise exception 'Nothing to approve here.'; end if;
  if not g.finished then raise exception 'This work is not finished yet.'; end if;
  if g.approved then raise exception 'Already approved.'; end if;
  if not v_boss and g.mine then raise exception 'You did this work yourself. Someone else must check it.'; end if;
  v_name := public.actor_name(p_name);
  update public.task_checks c set approved_by = auth.uid(), approved_by_name = v_name, approved_at = now()
  where c.due = p_due and c.unit_id is not distinct from p_unit and c.approved_at is null
    and c.template_id in (select w.template_id from public.work_rows(p_template, p_unit, p_due) w);
  update public.alerts set read_at = now() where ref = g.ref and read_at is null; -- nobody else needs to act on it
  if not v_boss then
    perform public.send_alert(array['manager', 'admin'], '{}', g.ref || '|approved',
      g.label || case when g.team = 'housekeeping' then ': cleaning approved' else ': maintenance approved' end, 'Checked by ' || v_name || '.');
  end if;
end $$;

-- Not good: the task goes back to the team with a reason.
create or replace function public.send_back(p_template int, p_unit int, p_due date, p_reason text, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.task_templates; v_boss boolean := public.has_role('admin', 'manager'); v_name text; v_label text; v_ref text;
begin
  if exists (select 1 from public.task_templates where id = p_template and frequency = 'breakfast') then raise exception 'Breakfast is only Yes or No. It can''t be sent back.'; end if;
  select * into t from public.task_templates where id = p_template;
  if not found or not (v_boss or (public.in_team('reception') and t.team in ('housekeeping', 'maintenance'))) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write what is not good.'; end if;
  v_name := public.actor_name(p_name);
  update public.task_checks set status = 'redo', note = left(trim(p_reason), 400) || ' (' || v_name || ')', approved_by = null, approved_by_name = null, approved_at = null
  where template_id = p_template and unit_id is not distinct from p_unit and due = p_due and status = 'done' and (v_boss or approved_at is null);
  if not found then raise exception 'This task was already approved or sent back.'; end if;
  select max(w.label), max(w.ref) into v_label, v_ref from public.work_rows(p_template, p_unit, p_due) w;
  update public.alerts set read_at = now() where ref = v_ref and read_at is null;
  perform public.send_alert('{}', array[t.team], v_ref || '|redo', v_label || ': please do again', t.title || '. ' || trim(p_reason));
end $$;

-- 9. Problems
create or replace function public.report_problem(p_text text, p_unit int default null, p_place text default '', p_template int default null, p_photo text default null, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_id uuid; v_where text;
begin
  if not public.has_role('admin', 'manager', 'staff') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'Describe the problem.'; end if;
  v_name := public.actor_name(p_name);
  perform public.need_fresh_photo(p_photo);
  insert into public.problems (template_id, unit_id, place, description, photo_path, reported_by, reported_by_name)
  values (p_template, p_unit, coalesce(trim(p_place), ''), trim(p_text), p_photo, auth.uid(), v_name) returning id into v_id;
  v_where := coalesce((select name from public.units where id = p_unit), nullif(trim(p_place), ''), 'Resort');
  perform public.send_alert(array['manager', 'admin'], array['maintenance'], 'problem|' || v_id, v_where || ': new problem', trim(p_text) || ' (' || v_name || ')');
end $$;

create or replace function public.solve_problem(p_id uuid, p_note text default '', p_photo text default null, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare p public.problems; v_name text; v_boss boolean := public.has_role('admin', 'manager');
begin
  select * into p from public.problems where id = p_id for update;
  if not found or not (v_boss or public.in_team('maintenance') or (public.has_role('staff') and p.reported_by = auth.uid())) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if p.status <> 'open' then raise exception 'This problem is already solved.'; end if;
  v_name := public.actor_name(p_name);
  perform public.need_fresh_photo(p_photo);
  update public.problems set status = case when v_boss then 'confirmed' else 'solved' end, solved_by = auth.uid(), solved_by_name = v_name, solved_at = now(),
    solved_note = coalesce(trim(p_note), ''), solved_photo_path = coalesce(p_photo, solved_photo_path),
    confirmed_by_name = case when v_boss then v_name end, confirmed_at = case when v_boss then now() end
  where id = p_id;
  update public.alerts set read_at = now() where ref = 'problem|' || p_id and read_at is null;
  if not v_boss then
    perform public.send_alert(array['manager', 'admin'], array['reception'], 'solved|' || p_id, 'Problem solved, please check', p.description || ' (by ' || v_name || ')');
  end if;
end $$;

create or replace function public.confirm_problem(p_id uuid, p_ok boolean, p_note text default '', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare p public.problems; v_name text; v_boss boolean := public.has_role('admin', 'manager');
begin
  if not (v_boss or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  select * into p from public.problems where id = p_id for update;
  if not found or p.status <> 'solved' then raise exception 'This problem is not waiting for a check.'; end if;
  if not v_boss and p.solved_by = auth.uid() then raise exception 'You did this work yourself. Someone else must check it.'; end if;
  v_name := public.actor_name(p_name);
  update public.alerts set read_at = now() where ref = 'solved|' || p_id and read_at is null;
  if p_ok then
    update public.problems set status = 'confirmed', confirmed_by_name = v_name, confirmed_at = now() where id = p_id;
    if not v_boss then
      perform public.send_alert(array['manager', 'admin'], '{}', 'confirmed|' || p_id, 'Problem fixed and checked', p.description || ' (checked by ' || v_name || ')');
    end if;
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'Write what is not good.'; end if;
    update public.problems set status = 'open', reopened = reopened + 1, reopen_note = left(trim(p_note), 400) || ' (' || v_name || ')' where id = p_id;
    perform public.send_alert('{}', array['maintenance'], 'problem|' || p_id, 'Problem not fixed yet', p.description || '. ' || trim(p_note));
  end if;
end $$;

-- Maintenance and reception see every problem still in progress; other staff see the ones they reported.
-- Finished ones stay a week for staff, and for ever for admin, manager and auditor.
create or replace function public.get_problems()
returns table (id uuid, unit_id int, unit_name text, place text, task text, description text, photo_path text, reported_by_name text, created_at timestamptz,
  status text, solved_by_name text, solved_at timestamptz, solved_note text, solved_photo_path text, confirmed_by_name text, confirmed_at timestamptz,
  reopened int, reopen_note text, mine boolean, solved_by_me boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.unit_id, u.name, p.place, t.title, p.description, p.photo_path, p.reported_by_name, p.created_at, p.status, p.solved_by_name, p.solved_at,
    p.solved_note, p.solved_photo_path, p.confirmed_by_name, p.confirmed_at, p.reopened, p.reopen_note,
    coalesce(p.reported_by = auth.uid(), false), coalesce(p.solved_by = auth.uid(), false)
  from public.problems p left join public.units u on u.id = p.unit_id left join public.task_templates t on t.id = p.template_id
  where public.has_role('admin', 'manager', 'auditor')
    or ((p.status <> 'confirmed' or p.confirmed_at > now() - interval '7 days')
      and (public.in_team('maintenance', 'reception') or (public.has_role('staff') and p.reported_by = auth.uid())))
  order by p.created_at desc, p.id
$$;

-- 10. Reception welcomes guests and collects what is left to pay: today's stays only.
--     Sends the remaining amount, never the price per night, the total or the phone number.
--     Reception reports the money as collected. Only a manager or admin records the payment, so nothing changes in the accounts before that.
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  note text not null default '' check (length(note) <= 200),
  status text not null default 'waiting' check (status in ('waiting', 'recorded', 'refused')),
  collected_by uuid references auth.users(id) on delete set null,
  collected_by_name text not null,
  created_at timestamptz not null default now(),
  handled_by_name text,
  handled_at timestamptz,
  reason text not null default '' check (length(reason) <= 300)
);
create index if not exists collections_res_idx on public.collections (reservation_id);
alter table public.collections enable row level security;
revoke all on public.collections from anon, authenticated;
grant select on public.collections to authenticated;
drop policy if exists collections_read on public.collections;
create policy collections_read on public.collections for select to authenticated using (public.has_role('admin', 'manager', 'auditor'));
drop trigger if exists audit_collections on public.collections;
create trigger audit_collections after insert or update or delete on public.collections for each row execute function public.audit_trigger();

create or replace function public.balance_of(p_reservation uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(r.total_amount - coalesce((select sum(p.amount) from public.payments p where p.reservation_id = r.id), 0), 0)
  from public.reservations r where r.id = p_reservation
$$;

drop function if exists public.get_guest_names();
drop function if exists public.get_reception_guests();
create function public.get_reception_guests()
returns table (reservation_id uuid, guest_name text, remaining numeric, waiting numeric, currency text, extra_beds int)
language sql stable security definer set search_path = public as $$
  select r.id, c.full_name, public.balance_of(r.id),
    coalesce((select sum(k.amount) from public.collections k where k.reservation_id = r.id and k.status = 'waiting'), 0),
    (select s.currency from public.settings s where s.id = 1), r.extra_beds
  from public.reservations r join public.clients c on c.id = r.client_id
  where public.in_team('reception') and r.status::text = 'confirmed'
    and public.resort_day(now()) between r.check_in and r.check_out
$$;

create or replace function public.report_collected(p_reservation uuid, p_amount numeric, p_note text default '', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text; r public.reservations; v_left numeric;
begin
  if not public.in_team('reception') then raise exception 'Your role is not allowed to do that.' using errcode = '42501'; end if;
  select * into r from public.reservations where id = p_reservation and status::text = 'confirmed'
    and public.resort_day(now()) between check_in and check_out for update;
  if not found then raise exception 'This booking is not on today''s list.'; end if;
  v_left := public.balance_of(r.id) - coalesce((select sum(k.amount) from public.collections k where k.reservation_id = r.id and k.status = 'waiting'), 0);
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) > v_left then raise exception 'The amount must be between 0 and what is left to pay.'; end if;
  v_name := public.actor_name(p_name);
  insert into public.collections (reservation_id, amount, note, collected_by, collected_by_name) values (r.id, round(p_amount, 2), left(coalesce(trim(p_note), ''), 200), auth.uid(), v_name);
  perform public.send_alert(array['manager', 'admin'], '{}', 'money|' || r.id,
    (select name from public.units where id = r.unit_id) || ': payment collected',
    round(p_amount, 2) || ' ' || (select currency from public.settings where id = 1) || ' by ' || v_name || '. Record it, then check the guest in.' || case when coalesce(trim(p_note), '') <> '' then ' Note: ' || trim(p_note) else '' end);
end $$;

create or replace function public.handle_collection(p_id uuid, p_record boolean, p_reason text default '', p_method text default 'cash') returns void
language plpgsql security definer set search_path = public as $$
declare k public.collections; v_name text; v_unit text;
begin
  if not public.has_role('admin', 'manager') then raise exception 'Your role is not allowed to do that.' using errcode = '42501'; end if;
  select * into k from public.collections where id = p_id for update;
  if not found or k.status <> 'waiting' then raise exception 'This payment was already handled.'; end if;
  v_name := public.actor_name(null);
  if p_record then
    if p_method is null or p_method not in ('cash', 'card', 'transfer', 'whish', 'other') then raise exception 'Unknown payment method'; end if;
    if k.amount > public.balance_of(k.reservation_id) then
      raise exception 'This is more than the guest still owes. Was the payment already recorded on the booking? If so, press "Not received or already recorded".';
    end if;
    insert into public.payments (reservation_id, amount, method, paid_at, note) values (k.reservation_id, k.amount, p_method, public.resort_day(k.created_at), concat_ws('. ', 'Collected by ' || k.collected_by_name, nullif(k.note, '')));
  elsif coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason.';
  end if;
  update public.collections set status = case when p_record then 'recorded' else 'refused' end, handled_by_name = v_name, handled_at = now(), reason = left(coalesce(trim(p_reason), ''), 300) where id = p_id;
  update public.alerts set read_at = now() where ref = 'money|' || k.reservation_id and read_at is null
    and not exists (select 1 from public.collections x where x.reservation_id = k.reservation_id and x.status = 'waiting');
  if not p_record then
    select u.name into v_unit from public.reservations r join public.units u on u.id = r.unit_id where r.id = k.reservation_id;
    perform public.send_alert('{}', array['reception'], 'refused|' || p_id, v_unit || ': payment not recorded', trim(p_reason) || ' (' || v_name || ')');
  end if;
end $$;

-- 11. Alerts on this phone
create or replace function public.read_alerts() returns void language sql security definer set search_path = public as $$
  update public.alerts set read_at = now() where user_id = auth.uid() and read_at is null
$$;
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'manager', 'staff') then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  -- The phone now belongs to whoever is signed in on it
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create or replace function public.drop_push(p_endpoint text) returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- 12. Who may call what
do $$ declare f text; begin
  foreach f in array array['actor_name(text)', 'need_fresh_photo(text)', 'send_alert(text[],text[],text,text,text)', 'work_rows(int,int,date)', 'balance_of(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['in_team(text[])', 'get_tasks(date,date)', 'complete_task(int,int,date,text,int,text,text,boolean)', 'get_unit_notes()', 'approve_work(int,int,date,text)',
    'send_back(int,int,date,text,text)', 'report_problem(text,int,text,int,text,text)', 'solve_problem(uuid,text,text,text)', 'confirm_problem(uuid,boolean,text,text)',
    'get_problems()', 'get_reception_guests()', 'report_collected(uuid,numeric,text,text)', 'handle_collection(uuid,boolean,text,text)', 'read_alerts()', 'save_push(text,text,text)', 'drop_push(text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
