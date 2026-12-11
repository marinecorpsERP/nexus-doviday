-- Доповіді v2: схема dv_*, функції доступу, RLS. Не чіпає старі erp_* таблиці.

-- ---------- Таблиці ----------
create table if not exists public.dv_units (
  id bigserial primary key,
  name text not null check (char_length(name) between 1 and 120),
  source_project text check (char_length(source_project) <= 200),
  active boolean not null default true,
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.dv_members (
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  user_id text not null references public.users(id) on delete cascade,
  role text not null check (role in ('head','member')),
  active boolean not null default true,
  primary key (unit_id, user_id)
);
create index if not exists dv_members_user_idx on public.dv_members(user_id) where active;
create table if not exists public.dv_settings (
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  key text not null check (key ~ '^[a-z_]{1,40}$'),
  value text not null default '',
  primary key (unit_id, key)
);
create table if not exists public.dv_categories (
  id bigserial primary key,
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  is_block boolean not null default true,      -- true: блок доповіді; false: лише мітка задачі
  sort int not null default 0,
  active boolean not null default true
);
create index if not exists dv_categories_unit_idx on public.dv_categories(unit_id);
create table if not exists public.dv_tasks (
  id bigserial primary key,
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  assignee_id text references public.users(id) on delete cascade,   -- null = усім учасникам
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  category_id bigint references public.dv_categories(id) on delete set null,
  priority smallint not null default 0 check (priority between 0 and 2),
  kind text not null default 'standing' check (kind in ('standing','own')),
  repeat text not null default 'none' check (repeat in ('none','daily','weekly')),
  repeat_dow int check (repeat_dow between 1 and 7),
  date_from date not null default current_date,
  date_to date,
  status text not null default 'active' check (status in ('active','paused','closed')),
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dv_tasks_unit_idx on public.dv_tasks(unit_id, status);
create index if not exists dv_tasks_assignee_idx on public.dv_tasks(assignee_id);
create table if not exists public.dv_reports (
  id bigserial primary key,
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  user_id text not null references public.users(id) on delete cascade,
  day date not null,
  status text not null default 'draft' check (status in ('draft','submitted')),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_id, user_id, day)
);
create index if not exists dv_reports_day_idx on public.dv_reports(unit_id, day);
create table if not exists public.dv_report_blocks (
  report_id bigint not null references public.dv_reports(id) on delete cascade,
  category_id bigint not null references public.dv_categories(id) on delete cascade,
  text text not null default '' check (char_length(text) <= 20000),
  links jsonb not null default '[]'::jsonb,
  filled boolean generated always as (btrim(text) <> '' or jsonb_array_length(links) > 0) stored,
  updated_at timestamptz not null default now(),
  primary key (report_id, category_id)
);
create table if not exists public.dv_report_tasks (
  report_id bigint not null references public.dv_reports(id) on delete cascade,
  task_id bigint not null references public.dv_tasks(id) on delete cascade,
  result text not null check (result in ('done','part','no','moved')),
  note text check (char_length(note) <= 500),
  moved_to date,
  primary key (report_id, task_id)
);
create index if not exists dv_report_tasks_task_idx on public.dv_report_tasks(task_id);
create table if not exists public.dv_comments (
  id bigserial primary key,
  unit_id bigint not null references public.dv_units(id) on delete cascade,
  task_id bigint references public.dv_tasks(id) on delete cascade,
  report_id bigint references public.dv_reports(id) on delete cascade,
  author_id text references public.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  check ((task_id is null) <> (report_id is null))
);
create index if not exists dv_comments_task_idx on public.dv_comments(task_id);
create index if not exists dv_comments_report_idx on public.dv_comments(report_id);
create table if not exists public.dv_history (
  id bigserial primary key,
  report_id bigint not null references public.dv_reports(id) on delete cascade,
  user_id text references public.users(id) on delete set null,
  at timestamptz not null default now(),
  field text not null,
  old_value text,
  new_value text
);
create index if not exists dv_history_report_idx on public.dv_history(report_id);

-- ---------- Хто я: функції доступу (security definer, лише читання users/dv_members) ----------
create or replace function public.dv_uid() returns text
language sql stable security definer set search_path = public as $$
  select id from public.users where active and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1
$$;
create or replace function public.dv_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where active and role = 'admin' and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
create or replace function public.dv_can_create() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where active and role in ('admin','manager') and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
-- 'admin' | 'head' | 'member' | null
create or replace function public.dv_role(p_unit bigint) returns text
language sql stable security definer set search_path = public as $$
  select case
    when public.dv_is_admin() then 'admin'
    else (select m.role from public.dv_members m where m.unit_id = p_unit and m.user_id = public.dv_uid() and m.active)
  end
$$;
create or replace function public.dv_is_boss(p_unit bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.dv_role(p_unit) in ('admin','head'), false)
$$;

-- ---------- RLS ----------
alter table public.dv_units enable row level security;
alter table public.dv_members enable row level security;
alter table public.dv_settings enable row level security;
alter table public.dv_categories enable row level security;
alter table public.dv_tasks enable row level security;
alter table public.dv_reports enable row level security;
alter table public.dv_report_blocks enable row level security;
alter table public.dv_report_tasks enable row level security;
alter table public.dv_comments enable row level security;
alter table public.dv_history enable row level security;

-- підрозділи: бачить будь-хто з роллю; змінює керівник/адмін; створення — через dv_create_unit
create policy dv_units_sel on public.dv_units for select to authenticated using (public.dv_role(id) is not null);
create policy dv_units_upd on public.dv_units for update to authenticated using (public.dv_is_boss(id)) with check (public.dv_is_boss(id));
-- учасники: керівник бачить усіх, учасник — лише себе
create policy dv_members_sel on public.dv_members for select to authenticated using (public.dv_is_boss(unit_id) or user_id = public.dv_uid());
create policy dv_members_ins on public.dv_members for insert to authenticated with check (public.dv_is_boss(unit_id));
create policy dv_members_upd on public.dv_members for update to authenticated using (public.dv_is_boss(unit_id)) with check (public.dv_is_boss(unit_id));
-- налаштування й категорії: читають усі учасники, пишуть керівник/адмін
create policy dv_settings_sel on public.dv_settings for select to authenticated using (public.dv_role(unit_id) is not null);
create policy dv_settings_ins on public.dv_settings for insert to authenticated with check (public.dv_is_boss(unit_id));
create policy dv_settings_upd on public.dv_settings for update to authenticated using (public.dv_is_boss(unit_id)) with check (public.dv_is_boss(unit_id));
create policy dv_categories_sel on public.dv_categories for select to authenticated using (public.dv_role(unit_id) is not null);
create policy dv_categories_ins on public.dv_categories for insert to authenticated with check (public.dv_is_boss(unit_id));
create policy dv_categories_upd on public.dv_categories for update to authenticated using (public.dv_is_boss(unit_id)) with check (public.dv_is_boss(unit_id));
-- задачі: керівник бачить усі; учасник — свої та призначені всім
create policy dv_tasks_sel on public.dv_tasks for select to authenticated using (
  public.dv_is_boss(unit_id) or (public.dv_role(unit_id) = 'member' and (assignee_id = public.dv_uid() or (assignee_id is null and kind = 'standing')))
);
create policy dv_tasks_ins on public.dv_tasks for insert to authenticated with check (public.dv_is_boss(unit_id));
create policy dv_tasks_upd on public.dv_tasks for update to authenticated using (public.dv_is_boss(unit_id)) with check (public.dv_is_boss(unit_id));
-- доповіді: лише читання напряму (запис — через функції): керівник усе, учасник своє
create policy dv_reports_sel on public.dv_reports for select to authenticated using (public.dv_is_boss(unit_id) or user_id = public.dv_uid());
create policy dv_blocks_sel on public.dv_report_blocks for select to authenticated using (
  exists (select 1 from public.dv_reports r where r.id = report_id and (public.dv_is_boss(r.unit_id) or r.user_id = public.dv_uid())));
create policy dv_rtasks_sel on public.dv_report_tasks for select to authenticated using (
  exists (select 1 from public.dv_reports r where r.id = report_id and (public.dv_is_boss(r.unit_id) or r.user_id = public.dv_uid())));
create policy dv_history_sel on public.dv_history for select to authenticated using (
  exists (select 1 from public.dv_reports r where r.id = report_id and (public.dv_is_boss(r.unit_id) or r.user_id = public.dv_uid())));
-- коментарі: бачить той, хто бачить задачу або доповідь; пише від свого імені; не змінюються
create policy dv_comments_sel on public.dv_comments for select to authenticated using (
  public.dv_is_boss(unit_id)
  or exists (select 1 from public.dv_tasks t where t.id = task_id and (t.assignee_id = public.dv_uid() or (t.assignee_id is null and t.kind = 'standing')) and public.dv_role(t.unit_id) = 'member')
  or exists (select 1 from public.dv_reports r where r.id = report_id and r.user_id = public.dv_uid()));
create policy dv_comments_ins on public.dv_comments for insert to authenticated with check (
  author_id = public.dv_uid() and (
    public.dv_is_boss(unit_id)
    or exists (select 1 from public.dv_tasks t where t.id = task_id and t.unit_id = dv_comments.unit_id and (t.assignee_id = public.dv_uid() or (t.assignee_id is null and t.kind = 'standing')) and public.dv_role(t.unit_id) = 'member')
    or exists (select 1 from public.dv_reports r where r.id = report_id and r.unit_id = dv_comments.unit_id and r.user_id = public.dv_uid())));

-- права ролей: анонім — нічого; authenticated — лише те, що дозволяє RLS
revoke all on public.dv_units, public.dv_members, public.dv_settings, public.dv_categories, public.dv_tasks, public.dv_reports, public.dv_report_blocks, public.dv_report_tasks, public.dv_comments, public.dv_history from anon, authenticated;
grant select, update on public.dv_units to authenticated;
grant select, insert, update on public.dv_members, public.dv_settings, public.dv_categories, public.dv_tasks to authenticated;
grant select on public.dv_reports, public.dv_report_blocks, public.dv_report_tasks, public.dv_history to authenticated;
grant select, insert on public.dv_comments to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------- Функції ----------
-- Список людей для вибору учасників (лише ті, хто створює підрозділи); без телефонів і пошт
create or replace function public.dv_people() returns table (id text, name text, role text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(u.name, u.id), u.role from public.users u where u.active and public.dv_can_create() order by 2
$$;
-- Створення підрозділу: творець стає керівником; шаблон 'blocks10' або 'empty'
create or replace function public.dv_create_unit(p_name text, p_template text default 'empty', p_source_project text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_uid text := public.dv_uid(); v_id bigint; v_titles text[] := array['План заходів у регіоні','ГО','Благодійні організації','Ветеранські підприємства','ОТГ','Ветеранська політика','Ради ветеранів','Лікарні','Кладовища','Блогери / медіа']; i int;
begin
  if not public.dv_can_create() then raise exception 'Створювати підрозділи можуть лише адміністратор і керівники'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then raise exception 'Вкажіть назву підрозділу (до 120 символів)'; end if;
  insert into public.dv_units(name, source_project, created_by) values (btrim(p_name), nullif(btrim(coalesce(p_source_project,'')),''), v_uid) returning id into v_id;
  insert into public.dv_members(unit_id, user_id, role) values (v_id, v_uid, 'head');
  insert into public.dv_settings(unit_id, key, value) values
    (v_id,'remind_time','16:00'),(v_id,'overdue_time','09:00'),(v_id,'summary_time','18:00'),(v_id,'work_days','1,2,3,4,5'),
    (v_id,'off_days',''),(v_id,'back_days','2'),(v_id,'require_results','1'),(v_id,'enabled','1');
  if p_template = 'blocks10' then
    for i in 1..array_length(v_titles,1) loop insert into public.dv_categories(unit_id,title,is_block,sort) values (v_id, v_titles[i], true, i); end loop;
    insert into public.dv_categories(unit_id,title,is_block,sort) values (v_id,'Інше',true,11);
  end if;
  return v_id;
end $$;
-- Підрозділи поточного користувача (для входу в застосунок)
create or replace function public.dv_my_units() returns table (id bigint, name text, active boolean, role text)
language sql stable security definer set search_path = public as $$
  select u.id, u.name, u.active, public.dv_role(u.id) from public.dv_units u where public.dv_role(u.id) is not null order by u.id
$$;
create or replace function public.dv_me() returns table (id text, name text, role text, can_create boolean)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(u.name,u.id), u.role, public.dv_can_create() from public.users u where u.id = public.dv_uid()
$$;

revoke execute on function public.dv_uid(), public.dv_is_admin(), public.dv_can_create(), public.dv_role(bigint), public.dv_is_boss(bigint),
  public.dv_people(), public.dv_create_unit(text,text,text), public.dv_my_units(), public.dv_me() from public, anon;
grant execute on function public.dv_uid(), public.dv_is_admin(), public.dv_can_create(), public.dv_role(bigint), public.dv_is_boss(bigint),
  public.dv_people(), public.dv_create_unit(text,text,text), public.dv_my_units(), public.dv_me() to authenticated;
