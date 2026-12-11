-- Етап 3: доповідь дня, журнал, аналітика. Лише об'єкти dv_*. Нічого не видаляє.

create or replace function public.dv_today() returns date language sql stable as $$ select (now() at time zone 'Europe/Kiev')::date $$;
create or replace function public.dv_setting(p_unit bigint, p_key text, p_def text) returns text
language sql stable security definer set search_path = public as $$ select coalesce((select value from public.dv_settings where unit_id = p_unit and key = p_key), p_def) $$;
-- Робочий день підрозділу: день тижня у «робочих» і дати немає серед вихідних
create or replace function public.dv_is_workday(p_unit bigint, p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select extract(isodow from p_day)::text = any (string_to_array(replace(public.dv_setting(p_unit, 'work_days', '1,2,3,4,5'), ' ', ''), ','))
     and p_day::text <> all (string_to_array(replace(public.dv_setting(p_unit, 'off_days', ''), ' ', ''), ','))
$$;
create or replace function public.dv_workdays(p_unit bigint, p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from generate_series(p_from, least(p_to, p_from + 400), interval '1 day') g(d) where public.dv_is_workday(p_unit, g.d::date)
$$;

-- План задач учасника на день (разові, щоденні, щотижневі + прострочені разові); з уже збереженими результатами
create or replace function public.dv_plan(p_unit bigint, p_user text, p_day date)
returns table (task_id bigint, title text, description text, category_id bigint, priority smallint, repeat text, overdue boolean, result text, note text, moved_to date)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.description, t.category_id, t.priority, t.repeat,
         (t.repeat = 'none' and t.date_from < p_day) as overdue, rt.result, rt.note, rt.moved_to
  from public.dv_tasks t
  left join public.dv_report_tasks rt on rt.task_id = t.id
       and rt.report_id = (select r.id from public.dv_reports r where r.unit_id = p_unit and r.user_id = p_user and r.day = p_day)
  where (public.dv_is_boss(p_unit) or (p_user = public.dv_uid() and public.dv_role(p_unit) = 'member'))
    and t.unit_id = p_unit and t.status = 'active'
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

-- Збереження/здача доповіді (лише власної, лише учасник; у межах «заднім числом»)
create or replace function public.dv_report_save(p_unit bigint, p_day date, p_blocks jsonb, p_results jsonb, p_submit boolean)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_uid text := public.dv_uid(); v_rep bigint; v_status text; v_back int; v_plan bigint[]; b jsonb; r jsonb; c public.dv_categories%rowtype;
  v_txt text; v_links jsonb; v_old text; v_oldl jsonb; l jsonb; v_task bigint; v_res text; v_note text; v_mv date; t public.dv_tasks%rowtype; v_missing int;
begin
  if v_uid is null or public.dv_role(p_unit) is distinct from 'member' then raise exception 'Доповіді подають учасники підрозділу'; end if;
  if not exists (select 1 from public.dv_units where id = p_unit and active) then raise exception 'Підрозділ вимкнено'; end if;
  v_back := coalesce(nullif(public.dv_setting(p_unit, 'back_days', '2'), '')::int, 2);
  if p_day is null or p_day > public.dv_today() then raise exception 'Не можна подати доповідь за майбутню дату'; end if;
  if p_day < public.dv_today() - v_back then raise exception 'Доповідь можна подати не раніше ніж за % дн. назад', v_back; end if;
  select array_agg(task_id) into v_plan from public.dv_plan(p_unit, v_uid, p_day);
  insert into public.dv_reports(unit_id, user_id, day) values (p_unit, v_uid, p_day) on conflict (unit_id, user_id, day) do nothing;
  select id, status into v_rep, v_status from public.dv_reports where unit_id = p_unit and user_id = v_uid and day = p_day for update;

  for b in select * from jsonb_array_elements(coalesce(p_blocks, '[]'::jsonb)) loop
    select * into c from public.dv_categories where id = (b ->> 'category_id')::bigint and unit_id = p_unit and is_block;
    if not found then raise exception 'Невідомий блок доповіді'; end if;
    v_txt := coalesce(b ->> 'text', '');
    if char_length(v_txt) > 20000 then raise exception 'Блок «%» задовгий (до 20000 символів)', c.title; end if;
    v_links := '[]'::jsonb;
    for l in select * from jsonb_array_elements(coalesce(b -> 'links', '[]'::jsonb)) loop
      if jsonb_typeof(l) <> 'string' or (l #>> '{}') !~ '^https?://[^[:space:]]+$' or char_length(l #>> '{}') > 500 then raise exception 'Посилання мають починатися з http:// або https:// (блок «%»)', c.title; end if;
      v_links := v_links || l;
    end loop;
    if jsonb_array_length(v_links) > 10 then raise exception 'У блоці «%» забагато посилань (до 10)', c.title; end if;
    select text, links into v_old, v_oldl from public.dv_report_blocks where report_id = v_rep and category_id = c.id;
    if v_old is distinct from v_txt or v_oldl is distinct from v_links then
      if v_status = 'submitted' then
        insert into public.dv_history(report_id, user_id, field, old_value, new_value)
        values (v_rep, v_uid, 'Блок: ' || c.title, left(coalesce(v_old, '') || case when jsonb_array_length(coalesce(v_oldl,'[]'::jsonb)) > 0 then ' [' || jsonb_array_length(v_oldl) || ' посил.]' else '' end, 500),
                left(v_txt || case when jsonb_array_length(v_links) > 0 then ' [' || jsonb_array_length(v_links) || ' посил.]' else '' end, 500));
      end if;
      insert into public.dv_report_blocks(report_id, category_id, text, links) values (v_rep, c.id, v_txt, v_links)
      on conflict (report_id, category_id) do update set text = excluded.text, links = excluded.links, updated_at = now();
    end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    v_task := (r ->> 'task_id')::bigint; v_res := r ->> 'result';
    if v_res is null or v_res = '' then continue; end if;
    if v_plan is null or not (v_task = any (v_plan)) then raise exception 'Задача не входить до плану цього дня'; end if;
    if v_res not in ('done','part','no','moved') then raise exception 'Невідомий результат'; end if;
    v_note := left(btrim(coalesce(r ->> 'note', '')), 500); v_mv := nullif(r ->> 'moved_to', '')::date;
    select * into t from public.dv_tasks where id = v_task;
    if v_res = 'moved' then
      if t.repeat <> 'none' then raise exception 'Повторювану задачу не переносять: оберіть «Не зроблено» з поясненням'; end if;
      if v_mv is null or v_mv <= p_day then raise exception 'Для переносу вкажіть дату пізніше за день доповіді (задача «%»)', t.title; end if;
      if char_length(v_note) < 3 then raise exception 'Вкажіть причину перенесення (задача «%»)', t.title; end if;
    end if;
    if v_res in ('part','no') and char_length(v_note) < 3 then raise exception 'Поясніть, чому не виконано повністю (задача «%»)', t.title; end if;
    if (select result from public.dv_report_tasks where report_id = v_rep and task_id = v_task) is distinct from v_res then
      if v_status = 'submitted' then
        insert into public.dv_history(report_id, user_id, field, old_value, new_value)
        values (v_rep, v_uid, 'Задача: ' || t.title, (select result from public.dv_report_tasks where report_id = v_rep and task_id = v_task), v_res);
      end if;
    end if;
    insert into public.dv_report_tasks(report_id, task_id, result, note, moved_to) values (v_rep, v_task, v_res, nullif(v_note, ''), case when v_res = 'moved' then v_mv end)
    on conflict (report_id, task_id) do update set result = excluded.result, note = excluded.note, moved_to = excluded.moved_to;
    if v_res = 'moved' and t.date_from is distinct from v_mv then
      update public.dv_tasks set date_from = v_mv where id = v_task;
      insert into public.dv_comments(unit_id, task_id, author_id, body)
      values (p_unit, v_task, v_uid, left('↪ Перенесено з доповіді ' || to_char(p_day, 'DD.MM.YYYY') || ' на ' || to_char(v_mv, 'DD.MM.YYYY') || '. Причина: ' || v_note, 2000));
    end if;
  end loop;

  if p_submit then
    if public.dv_setting(p_unit, 'require_results', '1') = '1' and v_plan is not null then
      select count(*) into v_missing from unnest(v_plan) pt where not exists (select 1 from public.dv_report_tasks x where x.report_id = v_rep and x.task_id = pt);
      if v_missing > 0 then raise exception 'Вкажіть результат по всіх задачах дня (лишилось: %)', v_missing; end if;
    end if;
    update public.dv_reports set status = 'submitted', submitted_at = coalesce(submitted_at, now()), updated_at = now() where id = v_rep;
  else
    update public.dv_reports set updated_at = now() where id = v_rep;
  end if;
  return v_rep;
end $$;

-- Коментарі до доповіді (бачить керівник і автор)
create or replace function public.dv_report_comments(p_report bigint) returns table (id bigint, author_id text, author_name text, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.author_id, coalesce(u.name, c.author_id), c.body, c.created_at
  from public.dv_comments c join public.dv_reports r on r.id = c.report_id left join public.users u on u.id = c.author_id
  where c.report_id = p_report and (public.dv_is_boss(r.unit_id) or r.user_id = public.dv_uid()) order by c.created_at
$$;
-- Історія змін поданої доповіді з іменами
create or replace function public.dv_report_history(p_report bigint) returns table (at timestamptz, user_name text, field text, old_value text, new_value text)
language sql stable security definer set search_path = public as $$
  select h.at, coalesce(u.name, h.user_id), h.field, h.old_value, h.new_value
  from public.dv_history h join public.dv_reports r on r.id = h.report_id left join public.users u on u.id = h.user_id
  where h.report_id = p_report and (public.dv_is_boss(r.unit_id) or r.user_id = public.dv_uid()) order by h.at
$$;

-- Аналітика за період (лише керівник)
create or replace function public.dv_analytics(p_unit bigint, p_from date, p_to date)
returns table (user_id text, name text, active boolean, submitted int, late int, drafts int, done int, part int, undone int, moved int, blocks_filled int, expected int)
language sql stable security definer set search_path = public as $$
  select m.user_id, coalesce(u.name, m.user_id), m.active,
    count(r.id) filter (where r.status = 'submitted')::int,
    count(r.id) filter (where r.status = 'submitted' and (r.submitted_at at time zone 'Europe/Kiev')::date > r.day)::int,
    count(r.id) filter (where r.status = 'draft')::int,
    coalesce(sum(x.n_done), 0)::int, coalesce(sum(x.n_part), 0)::int, coalesce(sum(x.n_no), 0)::int, coalesce(sum(x.n_moved), 0)::int,
    coalesce(sum(bf.n), 0)::int,
    public.dv_workdays(p_unit, p_from, least(p_to, public.dv_today()))
  from public.dv_members m join public.users u on u.id = m.user_id
  left join public.dv_reports r on r.unit_id = m.unit_id and r.user_id = m.user_id and r.day between p_from and p_to
  left join lateral (select count(*) filter (where result = 'done') as n_done, count(*) filter (where result = 'part') as n_part, count(*) filter (where result = 'no') as n_no, count(*) filter (where result = 'moved') as n_moved
                     from public.dv_report_tasks where report_id = r.id) x on true
  left join lateral (select count(*) as n from public.dv_report_blocks where report_id = r.id and filled) bf on true
  where m.unit_id = p_unit and m.role = 'member' and public.dv_is_boss(p_unit) and p_to - p_from <= 93
  group by m.user_id, u.name, m.active order by 2
$$;

revoke execute on function public.dv_today(), public.dv_setting(bigint,text,text), public.dv_is_workday(bigint,date), public.dv_workdays(bigint,date,date),
  public.dv_plan(bigint,text,date), public.dv_report_save(bigint,date,jsonb,jsonb,boolean), public.dv_report_comments(bigint), public.dv_report_history(bigint),
  public.dv_analytics(bigint,date,date) from public, anon;
grant execute on function public.dv_today(), public.dv_plan(bigint,text,date), public.dv_report_save(bigint,date,jsonb,jsonb,boolean),
  public.dv_report_comments(bigint), public.dv_report_history(bigint), public.dv_analytics(bigint,date,date) to authenticated;
