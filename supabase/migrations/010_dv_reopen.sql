-- Повернення задачі в роботу: скасування результату (виконавець — свій, керівник — будь-чий, з обов'язковим коментарем).
-- Результат видаляється; якщо це було «перенесено» і дату ніхто не змінював — дата повертається. Поданий звіт стає чернеткою
-- (щоб його довелося подати знову); пишеться історія, коментар у задачі й (для керівника) лист виконавцю.
alter table public.dv_outbox drop constraint if exists dv_outbox_kind_check;
alter table public.dv_outbox add constraint dv_outbox_kind_check check (kind in ('remind','overdue','summary','return'));

create or replace function public.dv_task_results(p_task bigint)
returns table (day date, user_id text, name text, result text, note text, moved_to date, report_status text)
language sql stable security definer set search_path = public as $$
  select r.day, r.user_id, coalesce(u.name, r.user_id), x.result, x.note, x.moved_to, r.status
  from public.dv_report_tasks x
  join public.dv_reports r on r.id = x.report_id
  join public.dv_tasks t on t.id = x.task_id
  left join public.users u on u.id = r.user_id
  where x.task_id = p_task and r.day >= public.dv_today() - 31
    and (public.dv_is_boss(t.unit_id) or (r.user_id = public.dv_uid() and public.dv_role(t.unit_id) = 'member'))
  order by r.day desc, 3
$$;

create or replace function public.dv_task_reopen(p_task bigint, p_user text, p_day date, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype; v_uid text := public.dv_uid(); v_boss boolean; v_rep bigint; v_status text; rt public.dv_report_tasks%rowtype; v_back int; v_today date := public.dv_today();
        v_cm text := nullif(btrim(coalesce(p_comment, '')), ''); v_unit text; v_mail text; v_site text := 'https://marinecorpserp.github.io/nexus-doviday/';
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  v_boss := public.dv_is_boss(t.unit_id);
  if v_boss then
    if v_cm is null or char_length(v_cm) < 3 then raise exception 'Керівник повертає задачу в роботу з коментарем (мінімум 3 символи)'; end if;
  else
    if public.dv_role(t.unit_id) is distinct from 'member' or p_user is distinct from v_uid then raise exception 'Немає права повертати цю задачу'; end if;
    v_back := coalesce(nullif(public.dv_setting(t.unit_id, 'back_days', '2'), '')::int, 2);
    if p_day is null or p_day > v_today or p_day < v_today - v_back then raise exception 'Результат можна змінювати лише за сьогодні й не раніше ніж % дн. назад', v_back; end if;
  end if;
  select r.id, r.status into v_rep, v_status from public.dv_reports r where r.unit_id = t.unit_id and r.user_id = p_user and r.day = p_day;
  if v_rep is null then raise exception 'Результату за цей день немає'; end if;
  select * into rt from public.dv_report_tasks where report_id = v_rep and task_id = p_task;
  if not found then raise exception 'Результату за цей день немає'; end if;
  if rt.result = 'moved' and rt.moved_from is not null and t.date_from = rt.moved_to then
    update public.dv_tasks set date_from = rt.moved_from where id = p_task;
  end if;
  delete from public.dv_report_tasks where report_id = v_rep and task_id = p_task;
  if v_status = 'submitted' then
    insert into public.dv_history(report_id, user_id, field, old_value, new_value) values (v_rep, v_uid, 'Задача: ' || t.title, rt.result, 'повернено в роботу');
    update public.dv_reports set status = 'draft', updated_at = now() where id = v_rep;
  end if;
  insert into public.dv_comments(unit_id, task_id, author_id, body)
  values (t.unit_id, p_task, v_uid, left('↻ Повернуто в роботу' || case when v_boss and p_user <> v_uid then ' керівником' else '' end || ' (результат за ' || to_char(p_day, 'DD.MM.YYYY') || ' скасовано)' || coalesce(': ' || v_cm, ''), 2000));
  if v_boss and p_user <> v_uid and public.dv_setting(t.unit_id, 'notify_return', '1') = '1' then
    select u.email into v_mail from public.users u where u.id = p_user and u.active;
    select name into v_unit from public.dv_units where id = t.unit_id;
    if v_mail is not null then
      insert into public.dv_outbox(unit_id, user_id, to_email, kind, day, subject, body)
      values (t.unit_id, p_user, v_mail, 'return', v_today, 'Задачу повернуто в роботу · ' || v_unit,
              'Керівник повернув у роботу задачу «' || t.title || '» (результат за ' || to_char(p_day, 'DD.MM.YYYY') || ' скасовано).' || E'\n' || 'Коментар: ' || v_cm || E'\n\n' || 'Відкрити: ' || v_site)
      on conflict (unit_id, user_id, kind, day) do update
        set body = public.dv_outbox.body || E'\n\n———\n\n' || excluded.body, subject = excluded.subject, sent_at = null, attempts = 0, error = null;
    end if;
  end if;
end $$;
revoke execute on function public.dv_task_results(bigint), public.dv_task_reopen(bigint,text,date,text) from public, anon;
grant execute on function public.dv_task_results(bigint), public.dv_task_reopen(bigint,text,date,text) to authenticated;
