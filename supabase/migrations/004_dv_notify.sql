-- Етап 4: нагадування, прострочені, зведення керівнику. Черга листів dv_outbox; розсилку виконує Apps Script (MailApp).
-- Лише об'єкти dv_*. Нічого не видаляє. pg_cron викликає dv_enqueue() кожні 5 хвилин.

create table if not exists public.dv_outbox (
  id bigserial primary key,
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  user_id text not null references public.users(id) on delete cascade,
  to_email text not null,
  kind text not null check (kind in ('remind','overdue','summary')),
  day date not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  error text,
  unique (unit_id, user_id, kind, day)
);
create index if not exists dv_outbox_pending_idx on public.dv_outbox(id) where sent_at is null;
alter table public.dv_outbox enable row level security;
revoke all on public.dv_outbox from anon, authenticated;
revoke all on sequence public.dv_outbox_id_seq from anon, authenticated;

-- Внутрішній план (без перевірки доступу) — для планувальника; публічний dv_plan тепер його обгортка з перевіркою
create or replace function public.dv_plan_internal(p_unit bigint, p_user text, p_day date)
returns table (task_id bigint, title text, description text, category_id bigint, priority smallint, repeat text, overdue boolean, result text, note text, moved_to date)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.description, t.category_id, t.priority, t.repeat,
         (t.repeat = 'none' and t.date_from < p_day) as overdue, rt.result, rt.note, rt.moved_to
  from public.dv_tasks t
  left join public.dv_report_tasks rt on rt.task_id = t.id
       and rt.report_id = (select r.id from public.dv_reports r where r.unit_id = p_unit and r.user_id = p_user and r.day = p_day)
  where t.unit_id = p_unit and t.status = 'active'
    and (t.assignee_id = p_user or (t.assignee_id is null and t.kind = 'standing'))
    and t.date_from <= p_day and (t.date_to is null or t.date_to >= p_day)
    and (
      (t.repeat = 'none' and (t.date_from = p_day or (
          (t.created_at at time zone 'Europe/Kiev')::date <= p_day
          and not exists (select 1 from public.dv_report_tasks x join public.dv_reports r on r.id = x.report_id
                          where x.task_id = t.id and r.user_id = p_user and r.day < p_day and x.result = 'done'))))
      or (t.repeat = 'daily' and public.dv_is_workday(p_unit, p_day))
      or (t.repeat = 'weekly' and extract(isodow from p_day)::int = t.repeat_dow))
  order by (t.repeat = 'none' and t.date_from < p_day) desc, t.priority desc, t.id
$$;
create or replace function public.dv_plan(p_unit bigint, p_user text, p_day date)
returns table (task_id bigint, title text, description text, category_id bigint, priority smallint, repeat text, overdue boolean, result text, note text, moved_to date)
language sql stable security definer set search_path = public as $$
  select * from public.dv_plan_internal(p_unit, p_user, p_day)
  where public.dv_is_boss(p_unit) or (p_user = public.dv_uid() and public.dv_role(p_unit) = 'member')
$$;

-- Чи настав час розсилки: від налаштованої хвилини до +3 годин (щоб після вмикання не сипалось запізно)
create or replace function public.dv_due(p_unit bigint, p_key text, p_def text, p_time time) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((extract(epoch from p_time) - extract(epoch from nullif(public.dv_setting(p_unit, p_key, p_def), '')::time)) / 60 between 0 and 180, false)
$$;

create or replace function public.dv_enqueue(p_now timestamp default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamp := coalesce(p_now, now() at time zone 'Europe/Kiev'); v_day date := v_now::date; v_t time := v_now::time;
  u record; m record; n int := 0; k int; v_cnt int; v_list text; v_site text := 'https://marinecorpserp.github.io/nexus-doviday/'; v_back int; d date; v_miss text; v_ov text;
begin
  for u in select id, name from public.dv_units where active and public.dv_setting(id, 'enabled', '1') = '1' and public.dv_is_workday(id, v_day) loop
    v_back := coalesce(nullif(public.dv_setting(u.id, 'back_days', '2'), '')::int, 2);
    -- 1) нагадування тим, хто ще не подав сьогодні
    if public.dv_setting(u.id, 'notify_remind', '1') = '1' and public.dv_due(u.id, 'remind_time', '16:00', v_t) then
      for m in select mm.user_id, us.email from public.dv_members mm join public.users us on us.id = mm.user_id
               where mm.unit_id = u.id and mm.role = 'member' and mm.active and us.active and us.email is not null
                 and not exists (select 1 from public.dv_reports r where r.unit_id = u.id and r.user_id = mm.user_id and r.day = v_day and r.status = 'submitted') loop
        select count(*) into v_cnt from public.dv_plan_internal(u.id, m.user_id, v_day);
        insert into public.dv_outbox(unit_id, user_id, to_email, kind, day, subject, body)
        values (u.id, m.user_id, m.email, 'remind', v_day, 'Нагадування: доповідь за сьогодні · ' || u.name,
          'Доповідь за ' || to_char(v_day, 'DD.MM.YYYY') || ' ще не подана.' || E'\n' || 'Задач у плані на сьогодні: ' || v_cnt || '.' || E'\n\n' || 'Відкрити: ' || v_site)
        on conflict (unit_id, user_id, kind, day) do nothing;
        get diagnostics k = row_count; n := n + k;
      end loop;
    end if;
    -- 2) прострочені задачі та пропущені доповіді (зранку)
    if public.dv_setting(u.id, 'notify_overdue', '1') = '1' and public.dv_due(u.id, 'overdue_time', '09:00', v_t) then
      for m in select mm.user_id, us.email from public.dv_members mm join public.users us on us.id = mm.user_id
               where mm.unit_id = u.id and mm.role = 'member' and mm.active and us.active and us.email is not null loop
        select string_agg('— ' || title, E'\n') into v_ov from (select title from public.dv_plan_internal(u.id, m.user_id, v_day) where overdue limit 10) q;
        v_miss := null;
        for d in select g::date from generate_series(v_day - v_back, v_day - 1, interval '1 day') g order by 1 loop
          if public.dv_is_workday(u.id, d) and not exists (select 1 from public.dv_reports r where r.unit_id = u.id and r.user_id = m.user_id and r.day = d and r.status = 'submitted') then
            v_miss := coalesce(v_miss || ', ', '') || to_char(d, 'DD.MM');
          end if;
        end loop;
        if v_ov is not null or v_miss is not null then
          insert into public.dv_outbox(unit_id, user_id, to_email, kind, day, subject, body)
          values (u.id, m.user_id, m.email, 'overdue', v_day, 'Є прострочене · ' || u.name,
            coalesce('Прострочені задачі:' || E'\n' || v_ov || E'\n\n', '') || coalesce('Не подано доповідь за: ' || v_miss || E'\n(ще можна подати в межах ' || v_back || ' дн.)' || E'\n\n', '') || 'Відкрити: ' || v_site)
          on conflict (unit_id, user_id, kind, day) do nothing;
          get diagnostics k = row_count; n := n + k;
        end if;
      end loop;
    end if;
    -- 3) зведення керівникам
    if public.dv_setting(u.id, 'notify_summary', '1') = '1' and public.dv_due(u.id, 'summary_time', '18:00', v_t) then
      select string_agg(case when r.status = 'submitted' then '✓ ' when r.status = 'draft' then '✎ ' else '✗ ' end || coalesce(us.name, mm.user_id)
                        || case when r.status = 'submitted' then '' when r.status = 'draft' then ' (чернетка)' else ' (не подано)' end, E'\n' order by us.name)
        into v_list
      from public.dv_members mm join public.users us on us.id = mm.user_id
      left join public.dv_reports r on r.unit_id = mm.unit_id and r.user_id = mm.user_id and r.day = v_day
      where mm.unit_id = u.id and mm.role = 'member' and mm.active;
      if v_list is not null then
        for m in select mm.user_id, us.email from public.dv_members mm join public.users us on us.id = mm.user_id
                 where mm.unit_id = u.id and mm.role = 'head' and mm.active and us.active and us.email is not null loop
          insert into public.dv_outbox(unit_id, user_id, to_email, kind, day, subject, body)
          values (u.id, m.user_id, m.email, 'summary', v_day, 'Зведення за ' || to_char(v_day, 'DD.MM') || ' · ' || u.name, v_list || E'\n\n' || 'Журнал: ' || v_site)
          on conflict (unit_id, user_id, kind, day) do nothing;
          get diagnostics k = row_count; n := n + k;
        end loop;
      end if;
    end if;
  end loop;
  return n;
end $$;

revoke execute on function public.dv_plan_internal(bigint,text,date), public.dv_due(bigint,text,text,time), public.dv_enqueue(timestamp) from public, anon, authenticated;
revoke execute on function public.dv_plan(bigint,text,date) from public, anon;
grant execute on function public.dv_plan(bigint,text,date) to authenticated;

-- Планувальник: кожні 5 хвилин
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'dv_enqueue';
select cron.schedule('dv_enqueue', '*/5 * * * *', 'select public.dv_enqueue()');
