-- Єдина модель життя задачі (етап 6).
-- 1) План дня містить усе, по чому в доповіді дня вже є результат (перенесена/виконана достроково задача не зникає з дня).
-- 2) Виконана задача не з'являється в наступні дні, навіть якщо її дата ще не настала (дострокове виконання).
-- 3) Перенесення зберігає стару дату: якщо в той самий день змінити результат (перенесено → виконано/не виконано), дату повертає назад.
-- 4) Задачі «для всіх» не переносяться (дата спільна); перенесення не вище за date_to; учасник не переносить у минуле.
alter table public.dv_report_tasks add column if not exists moved_from date;

drop function if exists public.dv_plan(bigint, text, date);
drop function if exists public.dv_plan_internal(bigint, text, date);

create function public.dv_plan_internal(p_unit bigint, p_user text, p_day date)
returns table (task_id bigint, title text, description text, category_id bigint, priority smallint, repeat text, overdue boolean, result text, note text, moved_to date, for_all boolean, date_from date, early boolean)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.description, t.category_id, t.priority, t.repeat,
         (t.repeat = 'none' and t.date_from < p_day) as overdue, rt.result, rt.note, rt.moved_to,
         (t.assignee_id is null) as for_all, t.date_from, (t.repeat = 'none' and t.date_from > p_day) as early
  from public.dv_tasks t
  left join public.dv_report_tasks rt on rt.task_id = t.id
       and rt.report_id = (select r.id from public.dv_reports r where r.unit_id = p_unit and r.user_id = p_user and r.day = p_day)
  where t.unit_id = p_unit
    and (
      rt.task_id is not null
      or (
        t.status = 'active'
        and (t.assignee_id = p_user or (t.assignee_id is null and t.kind = 'standing'))
        and t.date_from <= p_day and (t.date_to is null or t.date_to >= p_day)
        and (
          (t.repeat = 'none'
            and (t.date_from = p_day or (t.created_at at time zone 'Europe/Kiev')::date <= p_day)
            and not exists (select 1 from public.dv_report_tasks x join public.dv_reports r on r.id = x.report_id
                            where x.task_id = t.id and r.user_id = p_user and r.day < p_day and x.result = 'done'))
          or (t.repeat = 'daily' and public.dv_is_workday(p_unit, p_day))
          or (t.repeat = 'weekly' and extract(isodow from p_day)::int = t.repeat_dow))
      )
    )
  order by (t.repeat = 'none' and t.date_from < p_day) desc, t.priority desc, t.id
$$;
create function public.dv_plan(p_unit bigint, p_user text, p_day date)
returns table (task_id bigint, title text, description text, category_id bigint, priority smallint, repeat text, overdue boolean, result text, note text, moved_to date, for_all boolean, date_from date, early boolean)
language sql stable security definer set search_path = public as $$
  select * from public.dv_plan_internal(p_unit, p_user, p_day)
  where public.dv_is_boss(p_unit) or (p_user = public.dv_uid() and public.dv_role(p_unit) = 'member')
$$;
revoke execute on function public.dv_plan_internal(bigint,text,date) from public, anon, authenticated;
revoke execute on function public.dv_plan(bigint,text,date) from public, anon;
grant execute on function public.dv_plan(bigint,text,date) to authenticated;

create or replace function public.dv_report_save(p_unit bigint, p_day date, p_blocks jsonb, p_results jsonb, p_submit boolean)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_uid text := public.dv_uid(); v_rep bigint; v_status text; v_back int; v_plan bigint[]; b jsonb; r jsonb; c public.dv_categories%rowtype;
  v_txt text; v_links jsonb; v_old text; v_oldl jsonb; l jsonb; v_task bigint; v_res text; v_note text; v_mv date; t public.dv_tasks%rowtype; v_missing int;
  v_ores text; v_ofrom date; v_oto date; v_from date; v_ok boolean;
begin
  if v_uid is null or public.dv_role(p_unit) is distinct from 'member' then raise exception 'Доповіді подають учасники підрозділу'; end if;
  if not exists (select 1 from public.dv_units where id = p_unit and active) then raise exception 'Підрозділ вимкнено'; end if;
  v_back := coalesce(nullif(public.dv_setting(p_unit, 'back_days', '2'), '')::int, 2);
  if p_day is null or p_day > public.dv_today() then raise exception 'Не можна подати доповідь за майбутню дату'; end if;
  if p_day < public.dv_today() - v_back then raise exception 'Доповідь можна подати не раніше ніж за % дн. назад', v_back; end if;
  select array_agg(task_id) into v_plan from public.dv_plan_internal(p_unit, v_uid, p_day);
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
    if v_res not in ('done','part','no','moved') then raise exception 'Невідомий результат'; end if;
    select * into t from public.dv_tasks where id = v_task and unit_id = p_unit;
    if not found then raise exception 'Задачу не знайдено'; end if;
    v_ok := v_plan is not null and v_task = any (v_plan);
    if not v_ok then
      -- дострокове виконання разової задачі, яка стоїть на майбутню дату
      v_ok := v_res = 'done' and t.repeat = 'none' and t.status = 'active' and t.date_from > p_day
              and (t.assignee_id = v_uid or (t.assignee_id is null and t.kind = 'standing'));
    end if;
    if not v_ok then raise exception 'Задача не входить до плану цього дня'; end if;
    v_note := left(btrim(coalesce(r ->> 'note', '')), 500); v_mv := nullif(r ->> 'moved_to', '')::date;
    if v_res = 'moved' then
      if t.repeat <> 'none' then raise exception 'Повторювану задачу не переносять: оберіть «Не виконано» з поясненням'; end if;
      if t.assignee_id is distinct from v_uid then raise exception 'Задачу «для всіх» не переносять (дата спільна): оберіть «Не виконано» з поясненням'; end if;
      if v_mv is null or v_mv <= p_day then raise exception 'Для переносу вкажіть дату пізніше за день доповіді (задача «%»)', t.title; end if;
      if char_length(v_note) < 3 then raise exception 'Вкажіть причину перенесення (задача «%»)', t.title; end if;
    end if;
    if v_res in ('part','no') and char_length(v_note) < 3 then raise exception 'Поясніть, чому не виконано (задача «%»)', t.title; end if;
    select result, moved_from, moved_to into v_ores, v_ofrom, v_oto from public.dv_report_tasks where report_id = v_rep and task_id = v_task;
    if v_ores is distinct from v_res and v_status = 'submitted' then
      insert into public.dv_history(report_id, user_id, field, old_value, new_value) values (v_rep, v_uid, 'Задача: ' || t.title, v_ores, v_res);
    end if;
    v_from := null;
    if v_res = 'moved' then v_from := case when v_ores = 'moved' and v_ofrom is not null then v_ofrom else t.date_from end; end if;
    insert into public.dv_report_tasks(report_id, task_id, result, note, moved_to, moved_from)
    values (v_rep, v_task, v_res, nullif(v_note, ''), case when v_res = 'moved' then v_mv end, v_from)
    on conflict (report_id, task_id) do update set result = excluded.result, note = excluded.note, moved_to = excluded.moved_to, moved_from = excluded.moved_from;
    if v_res = 'moved' then
      if t.date_from is distinct from v_mv then
        update public.dv_tasks set date_from = v_mv, date_to = case when date_to is not null and date_to < v_mv then v_mv else date_to end where id = v_task;
        insert into public.dv_comments(unit_id, task_id, author_id, body)
        values (p_unit, v_task, v_uid, left('↪ Перенесено з доповіді ' || to_char(p_day, 'DD.MM.YYYY') || ' на ' || to_char(v_mv, 'DD.MM.YYYY') || '. Причина: ' || v_note, 2000));
      end if;
    elsif v_ores = 'moved' and v_ofrom is not null and t.date_from = v_oto then
      update public.dv_tasks set date_from = v_ofrom where id = v_task;
      insert into public.dv_comments(unit_id, task_id, author_id, body)
      values (p_unit, v_task, v_uid, left('↩ Перенесення скасовано (результат змінено). Дату повернуто на ' || to_char(v_ofrom, 'DD.MM.YYYY'), 2000));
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

create or replace function public.dv_task_result(p_task bigint, p_result text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype;
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  if p_result not in ('done','no') then raise exception 'Невідомий результат'; end if;
  perform public.dv_report_save(t.unit_id, public.dv_today(), '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('task_id', p_task, 'result', p_result, 'note', coalesce(p_note, ''))), false);
end $$;

create or replace function public.dv_task_move(p_task bigint, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype; v_uid text := public.dv_uid(); v_today date := public.dv_today(); v_boss boolean;
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  v_boss := public.dv_is_boss(t.unit_id);
  if not (v_boss or (t.assignee_id is not null and t.assignee_id = v_uid and public.dv_role(t.unit_id) = 'member')) then raise exception 'Немає права переносити цю задачу'; end if;
  if t.repeat <> 'none' then raise exception 'Повторювану задачу не переносять: змініть розклад або закрийте її'; end if;
  if t.status <> 'active' then raise exception 'Перенести можна лише активну задачу'; end if;
  if p_date is null then raise exception 'Вкажіть нову дату'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'Вкажіть причину перенесення'; end if;
  if not v_boss and p_date < v_today then raise exception 'Нова дата не може бути в минулому'; end if;
  -- виконавець переносить задачу з плану сьогодні: фіксуємо це в доповіді дня
  if not v_boss and p_date > v_today and exists (select 1 from public.dv_plan_internal(t.unit_id, v_uid, v_today) x where x.task_id = p_task) then
    perform public.dv_report_save(t.unit_id, v_today, '[]'::jsonb,
      jsonb_build_array(jsonb_build_object('task_id', p_task, 'result', 'moved', 'note', btrim(p_reason), 'moved_to', p_date)), false);
    return;
  end if;
  if p_date = t.date_from then raise exception 'Задача вже стоїть на цю дату'; end if;
  update public.dv_tasks set date_from = p_date, date_to = case when date_to is not null and date_to < p_date then p_date else date_to end where id = p_task;
  insert into public.dv_comments(unit_id, task_id, author_id, body)
  values (t.unit_id, p_task, v_uid, left('↪ Перенесено з ' || to_char(t.date_from, 'DD.MM.YYYY') || ' на ' || to_char(p_date, 'DD.MM.YYYY') || '. Причина: ' || btrim(p_reason), 2000));
end $$;
