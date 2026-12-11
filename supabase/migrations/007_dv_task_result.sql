-- Швидкий результат по задачі прямо з картки задачі (чернетка доповіді за сьогодні; подає доповідь учасник як і раніше).
create or replace function public.dv_task_result(p_task bigint, p_result text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype;
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  if p_result not in ('done','part','no') then raise exception 'Невідомий результат'; end if;
  perform public.dv_report_save(t.unit_id, public.dv_today(), '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('task_id', p_task, 'result', p_result, 'note', coalesce(p_note, ''))), false);
end $$;
revoke execute on function public.dv_task_result(bigint,text,text) from public, anon;
grant execute on function public.dv_task_result(bigint,text,text) to authenticated;

-- Перенесення виконавцем задачі з плану сьогодні тепер фіксується і в доповіді дня (результат «Перенесено» + причина), щоб керівник бачив це в журналі й доповіді.
create or replace function public.dv_task_move(p_task bigint, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype; v_uid text := public.dv_uid();
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  if not (public.dv_is_boss(t.unit_id) or (t.assignee_id is not null and t.assignee_id = v_uid and public.dv_role(t.unit_id) = 'member')) then raise exception 'Немає права переносити цю задачу'; end if;
  if t.repeat <> 'none' then raise exception 'Повторювану задачу не переносять: змініть розклад або закрийте її'; end if;
  if t.status <> 'active' then raise exception 'Перенести можна лише активну задачу'; end if;
  if p_date is null then raise exception 'Вкажіть нову дату'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'Вкажіть причину перенесення'; end if;
  if t.assignee_id = v_uid and public.dv_role(t.unit_id) = 'member' and p_date > public.dv_today()
     and exists (select 1 from public.dv_plan_internal(t.unit_id, v_uid, public.dv_today()) x where x.task_id = p_task) then
    perform public.dv_report_save(t.unit_id, public.dv_today(), '[]'::jsonb,
      jsonb_build_array(jsonb_build_object('task_id', p_task, 'result', 'moved', 'note', btrim(p_reason), 'moved_to', p_date)), false);
    return;
  end if;
  update public.dv_tasks set date_from = p_date where id = p_task;
  insert into public.dv_comments(unit_id, task_id, author_id, body)
  values (t.unit_id, p_task, v_uid, left('↪ Перенесено з ' || to_char(t.date_from, 'DD.MM.YYYY') || ' на ' || to_char(p_date, 'DD.MM.YYYY') || '. Причина: ' || btrim(p_reason), 2000));
end $$;
