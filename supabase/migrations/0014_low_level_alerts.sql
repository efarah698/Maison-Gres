-- Maison Gres update 10: alert the manager and the IT Admin when the mezout or the water tank is low.
-- Run once in the Supabase SQL Editor, after update 9. Safe to run again: a minimum you changed is kept.
--
-- Every reading at or below the minimum sends an alert, so a tank that stays low is announced again at the next check.
-- Like all alerts, the person who entered the reading doesn't get one.

do $$ begin
  if to_regclass('public.task_templates') is null or to_regprocedure('public.send_alert(text[],text[],text,text,text)') is null then
    raise exception 'Update 7 is not in this database yet. Run update-7-database.sql first, then this file again.';
  end if;
end $$;

-- 1. The minimum of each tank, in percent. Used only by tasks that ask for a level. 0 = no alert.
alter table public.task_templates add column if not exists low_level int not null default 30 check (low_level between 0 and 100);

-- 2. Look at each reading when it is saved
create or replace function public.level_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.task_templates; v_ref text; v_label text;
begin
  if new.level is null or new.status <> 'done' then return new; end if;
  select * into t from public.task_templates where id = new.template_id;
  if not t.asks_level then return new; end if;
  -- an older check filled in late says nothing about the tank now
  if exists (select 1 from public.task_checks c where c.template_id = new.template_id and c.unit_id is not distinct from new.unit_id
      and c.due > new.due and c.level is not null and c.status = 'done') then return new; end if;
  v_ref := concat_ws('|', 'level', new.template_id, new.unit_id);
  update public.alerts set read_at = now() where ref = v_ref and read_at is null; -- replaced by this reading
  if t.low_level > 0 and new.level <= t.low_level then
    v_label := concat_ws(': ', (select name from public.units where id = new.unit_id), coalesce(nullif(regexp_replace(t.title, '\s*\(.*\)$', ''), ''), t.title));
    perform public.send_alert(array['manager', 'admin'], '{}', v_ref, v_label || ' is low: ' || new.level || '%',
      'Your minimum is ' || t.low_level || '%. Time to refill. Read by ' || new.done_by_name || '.');
  end if;
  return new;
end $$;
revoke execute on function public.level_alert() from public, anon, authenticated;
drop trigger if exists task_checks_level_alert on public.task_checks;
create trigger task_checks_level_alert after insert or update of level on public.task_checks
  for each row execute function public.level_alert();

-- Last line on purpose: what is watched, and from which level. Change it in Staff > Checklists.
select title as reading, low_level as alert_at_or_below_percent, case when active then 'yes' else 'off' end as active
from public.task_templates where asks_level order by id;
