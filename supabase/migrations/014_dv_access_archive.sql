-- 014: доступ «Доповідей» (хто створює підрозділи, хто адмін), архів і видалення підрозділів, огляд для адміна.
alter table public.dv_units add column if not exists archived_at timestamptz;

create table if not exists public.dv_access (
  user_id text primary key references public.users(id) on delete cascade,
  level text not null check (level in ('creator','admin')),
  granted_by text, granted_at timestamptz not null default now()
);
alter table public.dv_access enable row level security;
revoke all on public.dv_access from anon, authenticated;

-- адмін «Доповідей»: адмін ERP або людина з рівнем admin у dv_access
create or replace function public.dv_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u where u.active and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and (u.role = 'admin' or exists (select 1 from public.dv_access a where a.user_id = u.id and a.level = 'admin')))
$$;
-- створювати підрозділи: адміни та люди з рівнем creator (роль manager у ERP більше сама по собі права не дає)
create or replace function public.dv_can_create() returns boolean
language sql stable security definer set search_path = public as $$
  select public.dv_is_admin() or exists (select 1 from public.users u join public.dv_access a on a.user_id = u.id
    where u.active and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

drop function if exists public.dv_me();
create function public.dv_me() returns table (id text, name text, role text, can_create boolean, is_admin boolean)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(u.name,u.id), u.role, public.dv_can_create(), public.dv_is_admin() from public.users u where u.id = public.dv_uid()
$$;
drop function if exists public.dv_my_units();
create function public.dv_my_units() returns table (id bigint, name text, active boolean, role text, archived boolean)
language sql stable security definer set search_path = public as $$
  select u.id, u.name, u.active, public.dv_role(u.id), u.archived_at is not null from public.dv_units u where public.dv_role(u.id) is not null order by u.id
$$;

-- доступ: перелік і зміна (лише адмін)
create or replace function public.dv_access_list() returns table (user_id text, name text, system_role text, level text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(u.name, u.id), u.role, case when u.role = 'admin' then 'admin' else a.level end
  from public.users u left join public.dv_access a on a.user_id = u.id
  where u.active and public.dv_is_admin() order by 2
$$;
create or replace function public.dv_access_set(p_user text, p_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.dv_is_admin() then raise exception 'Лише адміністратор може змінювати доступ'; end if;
  if not exists (select 1 from public.users where id = p_user and active) then raise exception 'Користувача не знайдено'; end if;
  if p_level is null or p_level = '' then delete from public.dv_access where user_id = p_user;
  elsif p_level in ('creator','admin') then
    insert into public.dv_access(user_id, level, granted_by) values (p_user, p_level, public.dv_uid())
    on conflict (user_id) do update set level = excluded.level, granted_by = excluded.granted_by, granted_at = now();
  else raise exception 'Невідомий рівень доступу'; end if;
end $$;

-- огляд усіх підрозділів для адміна
create or replace function public.dv_admin_units() returns table (id bigint, name text, active boolean, archived boolean, created_by_name text, created_at timestamptz,
  heads text, members int, open_tasks int, reports_7d int, last_report date)
language sql stable security definer set search_path = public as $$
  select u.id, u.name, u.active, u.archived_at is not null, coalesce(c.name, '—'), u.created_at,
    coalesce((select string_agg(coalesce(x.name, m.user_id), ', ' order by x.name) from public.dv_members m left join public.users x on x.id = m.user_id where m.unit_id = u.id and m.role = 'head' and m.active), '—'),
    (select count(*) from public.dv_members m where m.unit_id = u.id and m.role = 'member' and m.active)::int,
    (select count(*) from public.dv_tasks t where t.unit_id = u.id and t.status = 'active')::int,
    (select count(*) from public.dv_reports r where r.unit_id = u.id and r.status = 'submitted' and r.day >= public.dv_today() - 6)::int,
    (select max(r.day) from public.dv_reports r where r.unit_id = u.id and r.status = 'submitted')
  from public.dv_units u left join public.users c on c.id = u.created_by
  where public.dv_is_admin() order by u.archived_at is not null, u.id
$$;

-- архів: керівник підрозділу або адмін; архівний підрозділ вимкнено (без нагадувань і календаря), дані збережено
create or replace function public.dv_unit_archive(p_unit bigint, p_archive boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.dv_is_boss(p_unit) then raise exception 'Недостатньо прав'; end if;
  if p_archive then update public.dv_units set archived_at = now(), active = false where id = p_unit;
  else update public.dv_units set archived_at = null, active = true where id = p_unit; end if;
end $$;
-- видалення назавжди: адмін або той, хто створив підрозділ; потрібно ввести назву
create or replace function public.dv_unit_delete(p_unit bigint, p_confirm text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text; v_by text;
begin
  select name, created_by into v_name, v_by from public.dv_units where id = p_unit;
  if v_name is null then raise exception 'Підрозділ не знайдено'; end if;
  if not (public.dv_is_admin() or (v_by is not null and v_by = public.dv_uid() and public.dv_is_boss(p_unit))) then
    raise exception 'Видалити підрозділ може адміністратор або той, хто його створив. Інакше — архівуйте.'; end if;
  if btrim(coalesce(p_confirm, '')) is distinct from btrim(v_name) then raise exception 'Для видалення введіть точну назву підрозділу'; end if;
  delete from public.dv_units where id = p_unit;
end $$;

revoke execute on function public.dv_me(), public.dv_my_units(), public.dv_access_list(), public.dv_access_set(text,text), public.dv_admin_units(),
  public.dv_unit_archive(bigint,boolean), public.dv_unit_delete(bigint,text) from public, anon;
grant execute on function public.dv_me(), public.dv_my_units(), public.dv_access_list(), public.dv_access_set(text,text), public.dv_admin_units(),
  public.dv_unit_archive(bigint,boolean), public.dv_unit_delete(bigint,text) to authenticated;
