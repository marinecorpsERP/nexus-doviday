-- 016: задачі «Доповідей» для вкладки «Календар» усередині ERP 2.0 (застосовано 14.12.2026).
-- Ті самі правила, що й для Google-календаря (DovidayCalendar.gs): разові задачі з виконавцем, активні, не виконані; час — з налаштувань підрозділу.
create or replace function public.dv_calendar_items(p_email text)
returns table (task_id bigint, unit_name text, title text, starts timestamptz, minutes int, all_day boolean)
language sql stable security definer set search_path = public as $$
  with me as (select id from public.users where active and lower(email) = lower(coalesce(p_email, '')) limit 1)
  select t.id, un.name, t.title,
    ((t.date_from + coalesce(nullif(btrim(public.dv_setting(t.unit_id, 'calendar_time', '')), '')::time, time '09:00')) at time zone 'Europe/Kiev'),
    least(480, greatest(5, coalesce(nullif(public.dv_setting(t.unit_id, 'calendar_minutes', '30'), '')::int, 30))),
    nullif(btrim(public.dv_setting(t.unit_id, 'calendar_time', '')), '') is null
  from public.dv_tasks t
  join public.dv_units un on un.id = t.unit_id and un.active and un.archived_at is null
  where t.assignee_id = (select id from me) and t.repeat = 'none' and t.status = 'active'
    and t.date_from between public.dv_today() - 14 and public.dv_today() + 365
    and public.dv_setting(t.unit_id, 'enabled', '1') = '1'
    and not exists (select 1 from public.dv_report_tasks x where x.task_id = t.id and x.result = 'done')
  order by t.date_from, t.id
$$;
revoke execute on function public.dv_calendar_items(text) from public, anon, authenticated;
grant execute on function public.dv_calendar_items(text) to service_role;
