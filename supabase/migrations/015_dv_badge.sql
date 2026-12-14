-- 015: лічильник для меню «Доповіді» в ERP/МАТУЧЁТ та видимість пункту меню.
-- Для виконавця: open_today (на сьогодні, без результату), overdue (прострочені). Для керівника: missing — скільки учасників ще не подали доповідь
-- (рахується лише після часу нагадування підрозділу й лише в робочий день). visible — людина бере участь у «Доповідях» (або адмін / творець).
create or replace function public.dv_badge_internal(p_uid text)
returns table (visible boolean, open_today int, overdue int, missing int)
language plpgsql stable security definer set search_path = public as $$
declare v_day date := public.dv_today(); r record; p record; v_open int := 0; v_over int := 0; v_miss int := 0; v_vis boolean := false; v_now time := (now() at time zone 'Europe/Kiev')::time;
begin
  if p_uid is null or not exists (select 1 from public.users where id = p_uid and active) then
    return query select false, 0, 0, 0; return;
  end if;
  v_vis := exists (select 1 from public.users u where u.id = p_uid and u.role = 'admin') or exists (select 1 from public.dv_access a where a.user_id = p_uid)
    or exists (select 1 from public.dv_members m join public.dv_units un on un.id = m.unit_id where m.user_id = p_uid and m.active and un.archived_at is null);
  for r in select m.unit_id, m.role from public.dv_members m join public.dv_units un on un.id = m.unit_id
           where m.user_id = p_uid and m.active and un.active and un.archived_at is null and public.dv_setting(un.id, 'enabled', '1') = '1' loop
    if r.role = 'member' then
      for p in select * from public.dv_plan_internal(r.unit_id, p_uid, v_day) loop
        if p.result is null then if p.overdue then v_over := v_over + 1; else v_open := v_open + 1; end if; end if;
      end loop;
    elsif r.role = 'head' and public.dv_is_workday(r.unit_id, v_day)
          and v_now >= coalesce(nullif(public.dv_setting(r.unit_id, 'remind_time', '16:00'), '')::time, time '16:00') then
      v_miss := v_miss + (select count(*) from public.dv_members mm where mm.unit_id = r.unit_id and mm.role = 'member' and mm.active
        and not exists (select 1 from public.dv_reports rp where rp.unit_id = r.unit_id and rp.user_id = mm.user_id and rp.day = v_day and rp.status = 'submitted'));
    end if;
  end loop;
  return query select v_vis, v_open, v_over, v_miss;
end $$;

-- для сервера ERP (service_role): за поштою
create or replace function public.dv_badge(p_email text)
returns table (visible boolean, open_today int, overdue int, missing int)
language sql stable security definer set search_path = public as $$
  select b.* from public.dv_badge_internal((select id from public.users where active and lower(email) = lower(coalesce(p_email, '')) limit 1)) b
$$;
-- для застосунків, де людина вже увійшла (Supabase Auth)
create or replace function public.dv_my_badge()
returns table (visible boolean, open_today int, overdue int, missing int)
language sql stable security definer set search_path = public as $$
  select * from public.dv_badge_internal(public.dv_uid())
$$;
revoke execute on function public.dv_badge_internal(text), public.dv_badge(text), public.dv_my_badge() from public, anon, authenticated;
grant execute on function public.dv_badge(text) to service_role;
grant execute on function public.dv_my_badge() to authenticated;
