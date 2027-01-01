-- Maison Gres update 11, second part: a facture imported from a file, the stock report, and the count tasks.
-- Run once in the Supabase SQL Editor, after 0015. Safe to run again.
--
-- One import = one expense + the stock it brought, in one step: either everything is saved or nothing.
-- Kitchen: its own factures, into its own stock. Admin and Manager: all. Auditor: reads.

do $$ begin
  if to_regprocedure('public.link_barcode(text,int,numeric,text)') is null then
    raise exception 'Run the first part (0015) before this one.';
  end if;
end $$;

create table if not exists public.factures (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null unique references public.account_entries(id) on delete cascade, -- the expense: business, date, amount, photo, who
  supplier text not null check (length(trim(supplier)) between 1 and 100),
  number text not null default '' check (length(number) <= 40),
  currency text not null default '',      -- as printed on the facture
  total numeric(16,2) not null check (total > 0),
  rate numeric(16,4) not null default 1 check (rate > 0), -- how much of that currency is 1 of ours
  gap numeric(16,2) not null default 0    -- total minus the sum of the lines, when someone saved it all the same
);
create table if not exists public.facture_lines (
  id bigint generated always as identity primary key,
  facture_id uuid not null references public.factures(id) on delete cascade,
  text text not null check (length(text) <= 200),
  item_id int references public.stock_items(id) on delete restrict, -- null = not stock: delivery, tax, discount
  qty numeric(10,2),                      -- what was added to the stock, in the item's measure
  amount numeric(12,2) not null,          -- in our currency. A discount is negative
  check ((item_id is null) = (qty is null))
);
create index if not exists facture_lines_facture_idx on public.facture_lines (facture_id);
create index if not exists facture_lines_item_idx on public.facture_lines (item_id);
alter table public.stock_moves add column if not exists facture_id uuid references public.factures(id) on delete set null;
create index if not exists stock_moves_day_idx on public.stock_moves (day);
-- How suppliers write an item, so it is matched by itself the next time
create table if not exists public.stock_aliases (
  team text not null check (team in ('reception', 'kitchen')),
  key text not null check (length(key) between 1 and 200),
  item_id int not null references public.stock_items(id) on delete cascade,
  primary key (team, key)
);

alter table public.factures enable row level security;
alter table public.facture_lines enable row level security;
alter table public.stock_aliases enable row level security;
revoke all on public.factures, public.facture_lines, public.stock_aliases from anon, authenticated;
grant select on public.factures, public.facture_lines, public.stock_aliases to authenticated;
drop policy if exists fa_read on public.factures; -- whoever sees the expense sees the facture
create policy fa_read on public.factures for select to authenticated using (exists (select 1 from public.account_entries e where e.id = entry_id));
drop policy if exists fl_read on public.facture_lines;
create policy fl_read on public.facture_lines for select to authenticated using (exists (select 1 from public.factures f where f.id = facture_id));
drop policy if exists sa_read on public.stock_aliases;
create policy sa_read on public.stock_aliases for select to authenticated using (exists (select 1 from public.stock_items i where i.id = item_id));

-- "No. 00123/A" and "no 123a" are the same number
create or replace function public.facture_key(p text) returns text language sql immutable set search_path = public as $$
  select regexp_replace(regexp_replace(lower(coalesce(p, '')), '[^[:alnum:]]', '', 'g'), '^(no|nb|n)?0*', '') $$;

-- p_lines: [{"text", "amount", "item": 12, "qty": 24} | {"text", "amount", "team", "name", "measure", "category", "qty"} (new item) | {"text", "amount"} (not stock)]
-- Amounts are in the currency of the facture. Returns the stock items it touched, so the app can ask for missing barcodes.
create or replace function public.import_facture(p_business text, p_category int, p_supplier text, p_number text, p_day date, p_total numeric, p_currency text, p_rate numeric,
  p_lines jsonb, p_photo text default null, p_gap_ok boolean default false, p_name text default null)
returns table (item_id int, is_new boolean) language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare x record; v_entry uuid; v_id uuid; v_item int; v_team text; v_sum numeric; v_gap numeric; v_old record; v_new boolean; v_boss boolean := public.has_role('admin', 'manager');
begin
  if not (v_boss or public.in_team('kitchen')) then raise exception 'Your role is not allowed to do that.' using errcode = '42501'; end if;
  p_supplier := left(trim(regexp_replace(coalesce(p_supplier, ''), '\s+', ' ', 'g')), 100); p_number := left(trim(coalesce(p_number, '')), 40);
  if p_supplier = '' then raise exception 'Write the supplier.'; end if;
  if p_total is null or p_total <= 0 or p_rate is null or p_rate <= 0 or round(p_total / p_rate, 2) <= 0 then raise exception 'Check the amount.'; end if;
  if coalesce(jsonb_typeof(p_lines), '') <> 'array' or jsonb_array_length(p_lines) not between 1 and 300 then raise exception 'The facture has no lines, or more than 300.'; end if;

  -- The same facture twice. One at a time, so two phones can't both pass.
  perform pg_advisory_xact_lock(hashtext('facture'));
  select f.supplier, f.number, e.day, e.created_by_name into v_old from public.factures f join public.account_entries e on e.id = f.entry_id
   where e.cancelled_at is null and (
     (public.facture_key(p_number) <> '' and public.facture_key(f.number) = public.facture_key(p_number) and (public.stock_key(f.supplier) = public.stock_key(p_supplier) or f.total = round(p_total, 2)))
     or ((public.facture_key(p_number) = '' or public.facture_key(f.number) = '') and public.stock_key(f.supplier) = public.stock_key(p_supplier) and f.total = round(p_total, 2) and e.day = p_day)) limit 1;
  if found then raise exception 'This facture is already in the app: % % of %, added by %.', v_old.supplier, v_old.number, to_char(v_old.day, 'DD/MM/YYYY'), v_old.created_by_name; end if;

  select sum((l->>'amount')::numeric) into v_sum from jsonb_array_elements(p_lines) l;
  if exists (select 1 from jsonb_array_elements(p_lines) l where l->>'amount' is null) then raise exception 'Every line needs an amount. Write 0 if it was free.'; end if;
  v_gap := round(p_total - v_sum, 2);
  if abs(v_gap) > greatest(0.05, p_total * 0.0005) and not coalesce(p_gap_ok, false) then raise exception 'The lines add up to %, but the facture says %.', round(v_sum, 2), round(p_total, 2); end if;

  -- The expense. add_entry() checks the business, category, date and photo, and who may add it.
  perform public.add_entry(p_business, 'expense', p_category, round(p_total / p_rate, 2), p_day, left(p_supplier || case when p_number <> '' then ', facture ' || p_number else '' end, 300), p_photo, p_name);
  select e.id into strict v_entry from public.account_entries e where e.created_by = auth.uid() and e.created_at = now();
  insert into public.factures (entry_id, supplier, number, currency, total, rate, gap)
  values (v_entry, p_supplier, p_number, left(coalesce(trim(p_currency), ''), 10), round(p_total, 2), p_rate, case when abs(v_gap) > greatest(0.05, p_total * 0.0005) then v_gap else 0 end) returning id into v_id;

  for x in select e.ord, r.* from jsonb_array_elements(p_lines) with ordinality e(row, ord),
      jsonb_to_record(e.row) as r(text text, amount numeric, item int, team text, name text, measure text, category text, qty numeric) order by e.ord loop
    v_item := x.item; v_new := false;
    if v_item is null and x.team is not null then
      if x.team not in ('reception', 'kitchen') or not (v_boss or public.in_team(x.team)) then raise exception 'Your role is not allowed to do that.' using errcode = '42501'; end if;
      if public.stock_key(coalesce(x.name, '')) = '' or length(trim(x.name)) > 80 then raise exception 'Line %: check the name.', x.ord; end if;
      -- the same new item on two lines is added once
      select i.id into v_item from public.stock_items i where i.team = x.team and public.stock_key(i.name) = public.stock_key(x.name) and exists (select 1 from public.stock_moves m where m.item_id = i.id and m.facture_id = v_id);
      if v_item is null then
        if exists (select 1 from public.stock_items i where i.team = x.team and public.stock_key(i.name) = public.stock_key(x.name)) then raise exception '% is already on the stock list. Choose it from the list.', trim(x.name); end if;
        insert into public.stock_items (team, name, category, measure) values (x.team, trim(x.name), left(coalesce(trim(x.category), ''), 40), left(coalesce(nullif(trim(x.measure), ''), 'pcs'), 20)) returning id into v_item;
        v_new := true;
      end if;
    end if;
    if v_item is not null then
      if round(x.qty, 2) is null or round(x.qty, 2) <= 0 then raise exception 'Line %: check the quantity.', x.ord; end if;
      perform public.move_stock(v_item, 'in', x.qty, p_supplier || case when p_number <> '' then ', facture ' || p_number else '' end, p_name); -- checks the team, records who, closes the "running low" alert
      update public.stock_moves set facture_id = v_id where id = (select max(m.id) from public.stock_moves m where m.item_id = v_item);
      select i.team into v_team from public.stock_items i where i.id = v_item;
      if public.stock_key(coalesce(x.text, '')) <> '' then
        insert into public.stock_aliases (team, key, item_id) values (v_team, left(public.stock_key(x.text), 200), v_item) on conflict (team, key) do update set item_id = excluded.item_id;
      end if;
      item_id := v_item; is_new := v_new; return next;
    end if;
    insert into public.facture_lines (facture_id, text, item_id, qty, amount)
    values (v_id, left(coalesce(nullif(trim(x.text), ''), x.name, ''), 200), v_item, case when v_item is not null then round(x.qty, 2) end, round(x.amount / p_rate, 2));
  end loop;
end $$;

-- Cancelling the expense of a facture also takes its stock back out. Recorded as a negative purchase, so the report doesn't show it as used.
-- An item that was counted since then is left alone: the count already says what is really there.
create or replace function public.facture_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
declare x record; v_back numeric;
begin
  for x in select i.id, i.qty, sum(m.change) as added, max(m.id) as last_move from public.factures f join public.stock_moves m on m.facture_id = f.id join public.stock_items i on i.id = m.item_id
      where f.entry_id = new.id group by i.id, i.qty loop
    if exists (select 1 from public.stock_moves c where c.item_id = x.id and c.kind = 'count' and c.id > x.last_move) then continue; end if;
    v_back := least(x.added, x.qty);
    if v_back <= 0 then continue; end if;
    update public.stock_items set qty = qty - v_back where id = x.id;
    insert into public.stock_moves (item_id, kind, change, balance, note, done_by, done_by_name) values (x.id, 'in', -v_back, x.qty - v_back, 'Facture cancelled', auth.uid(), new.cancelled_by_name);
  end loop;
  return new;
end $$;
drop trigger if exists account_entries_facture_cancelled on public.account_entries;
create trigger account_entries_facture_cancelled after update of cancelled_at on public.account_entries
  for each row when (old.cancelled_at is null and new.cancelled_at is not null) execute function public.facture_cancelled();

-- The stock between two days. opening + bought - taken = what should be there. difference = what the counts corrected.
-- The very first count of an item is its starting stock, not a difference.
create or replace function public.get_stock_report(p_from date, p_to date)
returns table (item_id int, opening numeric, bought numeric, spent numeric, taken numeric, difference numeric, closing numeric, counted_on date)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.has_role('admin', 'manager', 'auditor') then raise exception 'Your role is not allowed to do that.' using errcode = '42501'; end if;
  return query
  with m as (
    select s.*, row_number() over (partition by s.item_id order by s.day, s.id) = 1 and s.kind = 'count' as first_count from public.stock_moves s where s.day <= p_to
  ), a as (
    select m.item_id,
      coalesce(sum(m.change) filter (where m.day < p_from or m.first_count), 0) as opening,
      coalesce(sum(m.change) filter (where m.day >= p_from and m.kind = 'in'), 0) as bought,
      coalesce(-sum(m.change) filter (where m.day >= p_from and m.kind = 'out'), 0) as taken,
      sum(m.change) filter (where m.day >= p_from and m.kind = 'count' and not m.first_count) as difference,
      sum(m.change) as closing,
      max(m.day) filter (where m.day >= p_from and m.kind = 'count') as counted_on
    from m group by m.item_id
  ), c as (
    select l.item_id, sum(l.amount) as spent from public.facture_lines l join public.factures f on f.id = l.facture_id join public.account_entries e on e.id = f.entry_id
    where e.cancelled_at is null and e.day between p_from and p_to and l.item_id is not null group by l.item_id
  )
  select i.id, coalesce(a.opening, 0), coalesce(a.bought, 0), coalesce(c.spent, 0), coalesce(a.taken, 0), coalesce(a.difference, 0), coalesce(a.closing, 0), a.counted_on
  from public.stock_items i left join a on a.item_id = i.id left join c on c.item_id = i.id
  where a.item_id is not null or c.item_id is not null;
end $$;

-- Counting: the liquor every week, everything else once a month (on the 1st, open for a week, like the weekly tasks).
alter table public.task_templates drop constraint if exists task_templates_frequency_check;
alter table public.task_templates add constraint task_templates_frequency_check
  check (frequency in ('daily','weekly','monthly','checkout','arrival','stay') or (frequency = 'breakfast' and team = 'kitchen'));
-- As in 0011, plus monthly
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
  where t.frequency = 'daily' or (t.frequency = 'weekly' and extract(dow from t.day)::int = t.weekday) or (t.frequency = 'monthly' and extract(day from t.day)::int = 1)
  union
  select t.id, r.unit_id, t.day from t
  join public.reservations r on (r.status::text = 'confirmed' or (r.status::text <> 'cancelled' and r.checked_in_at is not null))
    and ((t.frequency = 'checkout' and r.check_out = t.day)
      or (t.frequency = 'arrival' and r.check_in = t.day)
      or (t.frequency = 'stay' and r.check_in < t.day and t.day < r.check_out)
      or (t.frequency = 'breakfast' and r.breakfast and r.check_in < t.day and t.day <= r.check_out))
  join public.units u on u.id = r.unit_id and u.active
$$;
-- Done once: the audit log remembers, so running this file again never brings back a task you changed or switched off.
do $$ begin
  if not exists (select 1 from public.audit_log a where a.table_name = 'task_templates' and a.action = 'insert' and a.after->>'title' like 'Count all the stock%') then
    update public.task_templates set active = false where title like 'Count the stock%' and frequency = 'weekly' and active;
    insert into public.task_templates (team, title, title_ar, frequency, weekday, sort) values
      ('kitchen', 'Count the liquor: open Stock, press Count, scan each bottle', 'جرد المشروبات الكحولية: افتح المخزون، اضغط جرد، وامسح كل صنف', 'weekly', 1, 85),
      ('kitchen', 'Count all the stock: open Stock, press Count', 'جرد كل المخزون: افتح المخزون واضغط جرد', 'monthly', 1, 90),
      ('reception', 'Count all the stock: open Stock, press Count', 'جرد كل المخزون: افتح المخزون واضغط جرد', 'monthly', 1, 90);
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['import_facture(text,int,text,text,date,numeric,text,numeric,jsonb,text,boolean,text)', 'get_stock_report(date,date)', 'facture_key(text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke execute on function public.facture_cancelled() from public, anon, authenticated;
end $$;

-- Last line on purpose: shows that it worked.
select 'Update 11 is ready' as result, (select count(*) from public.stock_items where active) as stock_items, (select count(*) from public.stock_barcodes) as barcodes, (select count(*) from public.factures) as factures;
