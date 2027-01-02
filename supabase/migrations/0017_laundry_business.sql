-- Maison Gres update 12: the laundry of Maison Gres and of Orea, apart.
-- Run once in the Supabase SQL Editor, after update 9 (0013). Safe to run again.
--
-- Every laundry item, every trip to the laundry and every count belongs to one business.
-- The list you have now stays with Maison Gres, and Orea gets the same names without quantities. The new Excel file then replaces both lists.

do $$ begin
  if to_regprocedure('public.count_linen_item(int,int,int,int,text)') is null then
    raise exception 'Update 9 is not in this database yet. Run update-9-database.sql first, then this file again.';
  end if;
end $$;

-- 1. First time only
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'linen_items' and column_name = 'business') then
    alter table public.linen_items add column business text not null default 'gres' check (business in ('gres', 'orea'));
    alter table public.linen_counts add column business text not null default 'gres' check (business in ('gres', 'orea'));
    -- A trip for several units made before today can hold linen of both: it stays empty and shows under both
    alter table public.laundry_batches add column business text check (business in ('gres', 'orea'));
    update public.laundry_batches b set business = u.business from public.units u where u.id = b.unit_id;
    insert into public.linen_items (business, name, name_ar, washed) select 'orea', name, name_ar, washed from public.linen_items where active order by id;
    -- A count made before today mixes both businesses, so it can't be the start of either. It is cancelled, not deleted: it stays under Past counts.
    update public.linen_counts set cancelled_at = now(), cancelled_by_name = 'Update 12 (both businesses were counted together)' where cancelled_at is null;
  end if;
end $$;
grant insert (business) on public.linen_items to authenticated; -- chosen once, when the item is added
create index if not exists linen_counts_business_idx on public.linen_counts (business, counted_at desc);

create or replace function public.business_name(p text) returns text language sql immutable set search_path = public as $$ select case p when 'orea' then 'Orea' when 'gres' then 'Maison Gres' end $$;

-- 2. Trips to the laundry: the business comes from the items, and has to match the unit
create or replace function public.send_laundry(p_lines jsonb, p_unit int default null, p_note text default '', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_biz text[]; v_unit text;
begin
  if not (public.has_role('admin', 'manager') or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  select array_agg(distinct i.business) into v_biz from jsonb_to_recordset(p_lines) as l(item int, qty int) join public.linen_items i on i.id = l.item and i.active where l.qty <> 0;
  if v_biz is null then raise exception 'Write how many pieces.'; end if;
  select name into v_unit from public.units where id = p_unit and business <> v_biz[1];
  if cardinality(v_biz) > 1 or v_unit is not null then
    raise exception 'Send the laundry of Maison Gres and of Orea separately. If you don''t see two lists, refresh the app.';
  end if;
  insert into public.laundry_batches (business, unit_id, note, sent_by, sent_by_name) values (v_biz[1], p_unit, left(coalesce(trim(p_note), ''), 300), auth.uid(), public.actor_name(p_name)) returning id into v_id;
  insert into public.laundry_lines (batch_id, item_id, sent)
    select v_id, l.item, l.qty from jsonb_to_recordset(p_lines) as l(item int, qty int) join public.linen_items i on i.id = l.item and i.active where l.qty <> 0;
  if not found then raise exception 'Write how many pieces.'; end if;
end $$;

create or replace function public.receive_laundry(p_batch uuid, p_lines jsonb, p_close boolean default false, p_note text default '', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.laundry_batches; v_left int; v_got int; v_name text; v_list text;
begin
  if not (public.has_role('admin', 'manager') or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  select * into b from public.laundry_batches where id = p_batch for update;
  if not found or b.status not in ('out', 'missing') then raise exception 'This laundry is already closed. Refresh the page.'; end if;
  v_name := public.actor_name(p_name);
  if exists (select 1 from jsonb_to_recordset(p_lines) as l(item int, qty int) left join public.laundry_lines x on x.batch_id = p_batch and x.item_id = l.item
             where l.qty is null or l.qty < 0 or l.qty > coalesce(x.sent - x.returned, 0)) then
    raise exception 'More pieces came back than were sent. Check the numbers.';
  end if;
  select coalesce(sum(l.qty), 0) into v_got from jsonb_to_recordset(p_lines) as l(item int, qty int);
  if v_got = 0 and not (coalesce(p_close, false) and b.status = 'out') then raise exception 'Write how many pieces.'; end if;
  update public.laundry_lines x set returned = x.returned + l.qty
    from (select item, sum(qty)::int as qty from jsonb_to_recordset(p_lines) as j(item int, qty int) group by item) l where x.batch_id = p_batch and x.item_id = l.item;
  select sum(x.sent - x.returned), string_agg((x.sent - x.returned) || ' ' || i.name, ', ' order by i.id) filter (where x.sent > x.returned)
    into v_left, v_list from public.laundry_lines x join public.linen_items i on i.id = x.item_id where x.batch_id = p_batch;
  update public.laundry_batches set status = case when v_left = 0 then 'back' when p_close or b.status = 'missing' then 'missing' else 'out' end,
    closed_at = case when v_left = 0 or p_close or b.status = 'missing' then now() end, closed_by_name = case when v_left = 0 or p_close or b.status = 'missing' then v_name end,
    close_note = coalesce(nullif(left(trim(p_note), 300), ''), b.close_note) where id = p_batch;
  if v_left = 0 then
    update public.alerts set read_at = now() where ref = 'laundry|' || p_batch and read_at is null;
  elsif p_close and b.status = 'out' then
    perform public.send_alert(array['manager', 'admin'], '{}', 'laundry|' || p_batch,
      coalesce((select name from public.units where id = b.unit_id) || ': laundry missing', public.business_name(b.business) || ': laundry missing', 'Laundry missing'), v_list || '. Recorded by ' || v_name || '.');
  end if;
end $$;

-- 3. Counts, one business at a time
create or replace function public.save_linen_count(p_lines jsonb, p_note text default '', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_short text; v_more text; v_lost int; v_first boolean; v_biz text[];
begin
  if not (public.has_role('admin', 'manager') or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('linen'));
  select array_agg(distinct i.business) into v_biz from jsonb_to_recordset(p_lines) as l(item int) join public.linen_items i on i.id = l.item and i.active;
  if v_biz is null then raise exception 'Count every item. Write 0 if there is none.'; end if;
  if cardinality(v_biz) > 1 then raise exception 'Count Maison Gres and Orea separately. If you don''t see two lists, refresh the app.'; end if;
  if exists (select 1 from public.linen_items i left join jsonb_to_recordset(p_lines) as l(item int, rooms int, here int, out int) on l.item = i.id
             where i.active and i.business = v_biz[1] and (l.rooms is null or l.here is null)) then
    raise exception 'Count every item. Write 0 if there is none.';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) as l(item int, rooms int, here int, out int) where l.rooms not between 0 and 9999 or l.here not between 0 and 9999) then
    raise exception 'Check the quantity.';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) as l(item int, rooms int, here int, out int) join public.linen_items i on i.id = l.item and i.active
             join public.get_linen_stock() s on s.item_id = l.item where l.out is distinct from s.at_laundry) then
    raise exception 'Laundry went out or came back while you were counting. Check your numbers, then send again.';
  end if;
  v_name := public.actor_name(p_name);
  insert into public.linen_counts (business, note, counted_by, counted_by_name) values (v_biz[1], left(coalesce(trim(p_note), ''), 300), auth.uid(), v_name) returning id into v_id;
  -- The new count has no lines yet, so get_linen_stock() still answers from the one before
  insert into public.linen_count_lines (count_id, item_id, rooms, here, out, expected)
    select v_id, i.id, l.rooms, l.here, s.at_laundry, s.owned
    from jsonb_to_recordset(p_lines) as l(item int, rooms int, here int, out int) join public.linen_items i on i.id = l.item and i.active join public.get_linen_stock() s on s.item_id = i.id;
  select string_agg((x.expected - x.total) || ' ' || i.name, ', ' order by i.id) filter (where x.total < x.expected),
    string_agg((x.total - x.expected) || ' ' || i.name, ', ' order by i.id) filter (where x.total > x.expected),
    coalesce(sum(x.expected - x.total) filter (where x.total < x.expected), 0), bool_and(x.expected is null)
    into v_short, v_more, v_lost, v_first
    from (select item_id, expected, rooms + here + out as total from public.linen_count_lines where count_id = v_id) x join public.linen_items i on i.id = x.item_id;
  perform public.send_alert(array['manager', 'admin'], '{}', 'laundry|linen|' || v_id,
    public.business_name(v_biz[1]) || ': ' || case when v_lost > 0 then 'laundry stock counted, ' || v_lost || ' missing' when v_first then 'first count of the laundry stock done' else 'laundry stock counted, nothing missing' end,
    concat_ws('. ', 'Missing: ' || v_short, 'More than expected: ' || v_more, 'Counted by ' || v_name || '.'));
end $$;

create or replace function public.cancel_linen_count(p_id uuid, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('admin', 'manager') then raise exception 'Only the manager can cancel this.'; end if;
  perform pg_advisory_xact_lock(hashtext('linen'));
  if p_id is distinct from (select id from public.linen_counts where cancelled_at is null and business = (select business from public.linen_counts where id = p_id) order by counted_at desc limit 1) then
    raise exception 'Only the latest count can be cancelled.';
  end if;
  update public.linen_counts set cancelled_at = now(), cancelled_by_name = public.actor_name(p_name) where id = p_id;
  update public.alerts set read_at = now() where ref = 'laundry|linen|' || p_id and read_at is null;
end $$;

create or replace function public.count_linen_item(p_item int, p_rooms int, p_here int, p_out int, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_count uuid; v_name text; v_item text; v_biz text; s record;
begin
  if not (public.has_role('admin', 'manager') or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if p_rooms is null or p_here is null or p_rooms not between 0 and 9999 or p_here not between 0 and 9999 then raise exception 'Check the quantity.'; end if;
  perform pg_advisory_xact_lock(hashtext('linen'));
  select name, business into v_item, v_biz from public.linen_items where id = p_item and active;
  if not found then raise exception 'This item is off. Refresh the page.'; end if;
  select id into v_count from public.linen_counts where cancelled_at is null and business = v_biz order by counted_at desc limit 1;
  if v_count is null then raise exception 'Count everything first.'; end if;
  select * into s from public.get_linen_stock() where item_id = p_item;
  if s.owned is not null then raise exception 'This item already has a number. Refresh the page.'; end if;
  if p_out is distinct from s.at_laundry then raise exception 'Laundry went out or came back while you were counting. Check your numbers, then send again.'; end if;
  v_name := public.actor_name(p_name);
  insert into public.linen_count_lines (count_id, item_id, rooms, here, out, added_by_name, added_at) values (v_count, p_item, p_rooms, p_here, s.at_laundry, v_name, clock_timestamp());
  perform public.send_alert(array['manager', 'admin'], '{}', 'laundry|linen|' || v_count, public.business_name(v_biz) || ', counted for the first time: ' || v_item, (p_rooms + p_here + s.at_laundry) || ' pieces. Counted by ' || v_name || '.');
end $$;

create or replace function public.move_linen(p_item int, p_kind text, p_qty int, p_note text default '', p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_owned int; v_name text; v_item text; v_biz text;
begin
  if not (public.has_role('admin', 'manager') or public.in_team('reception')) then
    raise exception 'Your role is not allowed to do that.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('in', 'out') or p_qty is null or p_qty not between 1 and 9999 then raise exception 'Check the quantity.'; end if;
  perform pg_advisory_xact_lock(hashtext('linen'));
  select name, business into v_item, v_biz from public.linen_items where id = p_item and active;
  if not found then raise exception 'This item is off. Refresh the page.'; end if;
  select owned into v_owned from public.get_linen_stock() where item_id = p_item;
  if v_owned is null then raise exception 'Count this item first.'; end if;
  if p_kind = 'out' and p_qty > v_owned then raise exception 'The app shows only %. If that is wrong, do a new count.', v_owned; end if;
  v_name := public.actor_name(p_name);
  insert into public.linen_moves (item_id, kind, qty, note, done_by, done_by_name) values (p_item, p_kind, p_qty, left(coalesce(trim(p_note), ''), 200), auth.uid(), v_name);
  if p_kind = 'out' then
    perform public.send_alert(array['manager', 'admin'], '{}', 'laundry|linen|out', public.business_name(v_biz) || ', thrown away: ' || p_qty || ' ' || v_item, concat_ws('. ', nullif(trim(p_note), ''), 'Recorded by ' || v_name || '.'));
  end if;
end $$;

-- 4. The first count from Excel. p_rows: [{"business": "orea", "name": "Bath towel", "name_ar": "", "qty": 80, "washed": true}, ...]. No qty = not counted yet.
--    p_off: switch off the items of the same business that are not in the list.
create or replace function public.import_linen(p_rows jsonb, p_day date, p_off boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_biz text; v_id uuid; v_item int; v_items int[] := '{}'; v_all text[]; v_name text;
begin
  if not public.has_role('admin', 'manager') then raise exception 'Your role is not allowed to do that.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('linen'));
  if p_day is null or p_day > public.resort_day(now()) then raise exception 'Choose the day of the count.'; end if;
  select array_agg(distinct coalesce(x.business, '?')) into v_all from jsonb_to_recordset(p_rows) as x(business text);
  if not (v_all <@ array['gres', 'orea']) then raise exception 'This list doesn''t say what belongs to Maison Gres and what to Orea. Refresh the app and use the new file.'; end if;
  if not exists (select 1 from jsonb_to_recordset(p_rows) as x(qty numeric) where x.qty is not null) then raise exception 'There is no quantity in this list.'; end if;
  v_name := public.actor_name(null);
  foreach v_biz in array v_all loop
    if exists (select 1 from public.linen_counts where cancelled_at is null and business = v_biz) then
      raise exception 'The laundry stock of % was already counted. Import is only for the first count: cancel the old one first.', public.business_name(v_biz);
    end if;
    v_id := null;
    if exists (select 1 from jsonb_to_recordset(p_rows) as x(business text, qty numeric) where x.business = v_biz and x.qty is not null) then
      insert into public.linen_counts (business, counted_by, counted_by_name, imported, counted_at)
        values (v_biz, auth.uid(), v_name, true, least(clock_timestamp(), (p_day + time '12:00') at time zone 'Asia/Beirut')) returning id into v_id;
    end if;
    for r in select trim(x.name) as name, left(coalesce(trim(x.name_ar), ''), 60) as name_ar, x.qty, coalesce(x.washed, true) as washed
      from rows from (jsonb_to_recordset(p_rows) as (business text, name text, name_ar text, qty numeric, washed boolean)) with ordinality as x(business, name, name_ar, qty, washed, n)
      where x.business = v_biz order by x.n loop
      if coalesce(r.name, '') = '' or length(r.name) > 60 then raise exception 'Every item needs a name of 60 letters at most.'; end if;
      if r.qty is not null and (r.qty <> trunc(r.qty) or r.qty not between 0 and 9999) then raise exception 'Check the quantity of %.', r.name; end if;
      select id into v_item from public.linen_items where business = v_biz and public.stock_key(name) = public.stock_key(r.name) order by id limit 1;
      if v_item is null then
        insert into public.linen_items (business, name, name_ar, washed) values (v_biz, r.name, r.name_ar, r.washed) returning id into v_item;
      elsif v_item = any(v_items) then raise exception '% is in the list twice.', r.name;
      else
        update public.linen_items set active = true, washed = r.washed, name = r.name, name_ar = coalesce(nullif(r.name_ar, ''), name_ar) where id = v_item;
      end if;
      v_items := v_items || v_item;
      if r.qty is not null then insert into public.linen_count_lines (count_id, item_id, rooms, here, out) values (v_id, v_item, 0, r.qty, 0); end if;
    end loop;
    if v_id is not null then
      perform public.send_alert(array['manager', 'admin'], '{}', 'laundry|linen|' || v_id, public.business_name(v_biz) || ': first count of the laundry stock done', 'Imported from Excel by ' || v_name || '.');
    end if;
  end loop;
  if p_off then update public.linen_items set active = false where active and business = any(v_all) and id <> all(v_items); end if;
end $$;

-- 5. Who may call what
do $$ declare f text; begin
  foreach f in array array['business_name(text)', 'send_laundry(jsonb,int,text,text)', 'receive_laundry(uuid,jsonb,boolean,text,text)', 'save_linen_count(jsonb,text,text)', 'cancel_linen_count(uuid,text)', 'count_linen_item(int,int,int,int,text)', 'move_linen(int,text,int,text,text)', 'import_linen(jsonb,date,boolean)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- Last line on purpose: how many items each business has now
select case business when 'orea' then 'Orea' else 'Maison Gres' end as laundry_of, count(*) filter (where active) as items from public.linen_items group by business order by business;
