-- 017: загальний дашборд по підрозділах (застосовано 14.12.2026). Для кожного доступного підрозділу: керівнику/адміну — зведення по всіх учасниках, учаснику — по ньому самому.
-- участнику — по нему самому. Только чтение; права определяет dv_role().
create or replace function public.dv_dashboard()
returns table (r_unit bigint, r_name text, r_role text, r_active boolean, r_archived boolean, r_workday boolean,
  r_members int, r_submitted int, r_drafts int, r_open int, r_overdue int, r_done int, r_no int, r_moved int, r_rate7 int)
language plpgsql stable security definer set search_path = public as $$
declare v_day date := public.dv_today(); v_me text := public.dv_uid(); u record; m record; p record; i int; d date;
  n_mem int; n_sub int; n_dr int; n_open int; n_over int; n_done int; n_no int; n_mv int; e7 int; s7 int; boss boolean; wd boolean;
begin
  for u in select un.id, un.name, un.active, un.archived_at, public.dv_role(un.id) as role from public.dv_units un
           where public.dv_role(un.id) is not null order by (un.archived_at is not null), un.id loop
    boss := u.role in ('admin', 'head');
    wd := public.dv_is_workday(u.id, v_day);
    n_mem := 0; n_sub := 0; n_dr := 0; n_open := 0; n_over := 0; n_done := 0; n_no := 0; n_mv := 0; e7 := 0; s7 := 0;
    for m in select mm.user_id from public.dv_members mm
             where mm.unit_id = u.id and mm.active and mm.role = 'member' and (boss or mm.user_id = v_me) loop
      n_mem := n_mem + 1;
      if exists (select 1 from public.dv_reports r where r.unit_id = u.id and r.user_id = m.user_id and r.day = v_day and r.status = 'submitted') then n_sub := n_sub + 1;
      elsif exists (select 1 from public.dv_reports r where r.unit_id = u.id and r.user_id = m.user_id and r.day = v_day and r.status = 'draft') then n_dr := n_dr + 1; end if;
      for p in select * from public.dv_plan_internal(u.id, m.user_id, v_day) loop
        if p.result is null then if p.overdue then n_over := n_over + 1; else n_open := n_open + 1; end if;
        elsif p.result = 'done' then n_done := n_done + 1;
        elsif p.result = 'moved' then n_mv := n_mv + 1;
        else n_no := n_no + 1; end if;
      end loop;
      for i in 0..6 loop
        d := v_day - i;
        if public.dv_is_workday(u.id, d) then
          e7 := e7 + 1;
          if exists (select 1 from public.dv_reports r where r.unit_id = u.id and r.user_id = m.user_id and r.day = d and r.status = 'submitted') then s7 := s7 + 1; end if;
        end if;
      end loop;
    end loop;
    return query select u.id, u.name, u.role, u.active, u.archived_at is not null, wd, n_mem, n_sub, n_dr, n_open, n_over, n_done, n_no, n_mv,
      case when e7 = 0 then null else round(100.0 * s7 / e7)::int end;
  end loop;
end $$;
revoke execute on function public.dv_dashboard() from public, anon;
grant execute on function public.dv_dashboard() to authenticated;
