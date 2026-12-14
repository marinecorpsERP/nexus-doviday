-- Аналітика: список задач за результатом (для клікабельних показників керівника). Лише керівник/адмін підрозділу.
create or replace function public.dv_analytics_tasks(p_unit bigint, p_from date, p_to date, p_result text default null, p_user text default null)
returns table (day date, user_id text, user_name text, task_id bigint, title text, result text, note text, moved_to date)
language sql stable security definer set search_path = public as $$
  select r.day, r.user_id, coalesce(u.name, r.user_id), t.id, t.title, x.result, x.note, x.moved_to
  from public.dv_reports r
  join public.dv_report_tasks x on x.report_id = r.id
  join public.dv_tasks t on t.id = x.task_id
  left join public.users u on u.id = r.user_id
  where r.unit_id = p_unit and public.dv_is_boss(p_unit) and p_to - p_from <= 93
    and r.day between p_from and p_to
    and (p_user is null or r.user_id = p_user)
    and (p_result is null or x.result = p_result or (p_result = 'bad' and x.result in ('part', 'no')))
  order by r.day desc, 3, t.title
$$;
revoke execute on function public.dv_analytics_tasks(bigint,date,date,text,text) from public, anon;
grant execute on function public.dv_analytics_tasks(bigint,date,date,text,text) to authenticated;
