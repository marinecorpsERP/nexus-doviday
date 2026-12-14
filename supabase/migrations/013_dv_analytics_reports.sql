-- Аналітика: список доповідей (подані / із запізненням / чернетки) для клікабельних показників керівника.
create or replace function public.dv_analytics_reports(p_unit bigint, p_from date, p_to date, p_kind text, p_user text default null)
returns table (day date, user_id text, user_name text, status text, submitted_at timestamptz, late_days int)
language sql stable security definer set search_path = public as $$
  select r.day, r.user_id, coalesce(u.name, r.user_id), r.status, r.submitted_at,
    case when r.status = 'submitted' then greatest(0, (r.submitted_at at time zone 'Europe/Kiev')::date - r.day) else 0 end
  from public.dv_reports r
  join public.dv_members m on m.unit_id = r.unit_id and m.user_id = r.user_id and m.role = 'member'
  left join public.users u on u.id = r.user_id
  where r.unit_id = p_unit and public.dv_is_boss(p_unit) and p_to - p_from <= 93
    and r.day between p_from and p_to and (p_user is null or r.user_id = p_user)
    and (case p_kind when 'submitted' then r.status = 'submitted'
      when 'late' then r.status = 'submitted' and (r.submitted_at at time zone 'Europe/Kiev')::date > r.day
      when 'draft' then r.status = 'draft' else false end)
  order by r.day desc, 3
$$;
revoke execute on function public.dv_analytics_reports(bigint,date,date,text,text) from public, anon;
grant execute on function public.dv_analytics_reports(bigint,date,date,text,text) to authenticated;
