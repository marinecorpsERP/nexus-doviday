-- Етап 2: учасники, категорії, задачі, коментарі, перенесення з причиною.
-- Лише таблиці/функції dv_*. Нічого не видаляє.

-- updated_at для задач
create or replace function public.dv_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists dv_tasks_touch on public.dv_tasks;
create trigger dv_tasks_touch before update on public.dv_tasks for each row execute function public.dv_touch();

-- У підрозділі завжди лишається хоча б один активний керівник
create or replace function public.dv_guard_head() returns trigger language plpgsql as $$
begin
  if old.role = 'head' and old.active and (new.role <> 'head' or not new.active)
     and not exists (select 1 from public.dv_members m where m.unit_id = old.unit_id and m.role = 'head' and m.active and m.user_id <> old.user_id) then
    raise exception 'У підрозділі має лишитися хоча б один керівник';
  end if;
  return new;
end $$;
drop trigger if exists dv_members_guard on public.dv_members;
create trigger dv_members_guard before update on public.dv_members for each row execute function public.dv_guard_head();

-- Перевірки задачі: виконавець — активний учасник цього підрозділу; категорія — з цього підрозділу; дати й повтор
create or replace function public.dv_task_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and not exists (select 1 from public.dv_members m where m.unit_id = new.unit_id and m.user_id = new.assignee_id and m.active) then
    raise exception 'Виконавець має бути активним учасником підрозділу';
  end if;
  if new.category_id is not null and not exists (select 1 from public.dv_categories c where c.id = new.category_id and c.unit_id = new.unit_id) then
    raise exception 'Категорія з іншого підрозділу';
  end if;
  if new.date_to is not null and new.date_to < new.date_from then raise exception 'Кінцева дата раніше за початкову'; end if;
  if new.repeat = 'weekly' and new.repeat_dow is null then raise exception 'Для щотижневого повтору вкажіть день тижня'; end if;
  if new.repeat <> 'weekly' then new.repeat_dow := null; end if;
  return new;
end $$;
drop trigger if exists dv_tasks_check on public.dv_tasks;
create trigger dv_tasks_check before insert or update on public.dv_tasks for each row execute function public.dv_task_check();

-- Люди підрозділу з іменами: керівник — усі, учасник — лише себе
create or replace function public.dv_unit_people(p_unit bigint) returns table (user_id text, name text, role text, active boolean)
language sql stable security definer set search_path = public as $$
  select m.user_id, coalesce(u.name, u.id), m.role, m.active
  from public.dv_members m join public.users u on u.id = m.user_id
  where m.unit_id = p_unit and (public.dv_is_boss(p_unit) or m.user_id = public.dv_uid()) order by (m.role = 'head') desc, 2
$$;
-- Кого можна додати (лише керівнику підрозділу)
create or replace function public.dv_candidates(p_unit bigint) returns table (id text, name text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(u.name, u.id) from public.users u
  where public.dv_is_boss(p_unit) and u.active and not exists (select 1 from public.dv_members m where m.unit_id = p_unit and m.user_id = u.id) order by 2
$$;
-- Коментарі задачі з іменами авторів (з перевіркою доступу до задачі)
create or replace function public.dv_task_comments(p_task bigint) returns table (id bigint, author_id text, author_name text, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.author_id, coalesce(u.name, c.author_id), c.body, c.created_at
  from public.dv_comments c join public.dv_tasks t on t.id = c.task_id left join public.users u on u.id = c.author_id
  where c.task_id = p_task and (public.dv_is_boss(t.unit_id) or (public.dv_role(t.unit_id) = 'member' and (t.assignee_id = public.dv_uid() or (t.assignee_id is null and t.kind = 'standing'))))
  order by c.created_at
$$;
-- Своя задача учасника
create or replace function public.dv_task_add_own(p_unit bigint, p_title text, p_description text default '', p_date date default current_date) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if public.dv_role(p_unit) is null then raise exception 'Немає доступу до підрозділу'; end if;
  if public.dv_uid() is null or not exists (select 1 from public.dv_members m where m.unit_id = p_unit and m.user_id = public.dv_uid() and m.active) then
    raise exception 'Свої задачі додають учасники підрозділу';
  end if;
  insert into public.dv_tasks(unit_id, assignee_id, title, description, kind, date_from, created_by)
  values (p_unit, public.dv_uid(), btrim(p_title), coalesce(p_description, ''), 'own', coalesce(p_date, current_date), public.dv_uid()) returning id into v_id;
  return v_id;
end $$;
-- Перенесення разової задачі на іншу дату (керівник або виконавець), причина обов'язкова
create or replace function public.dv_task_move(p_task bigint, p_date date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype;
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  if not (public.dv_is_boss(t.unit_id) or (t.assignee_id is not null and t.assignee_id = public.dv_uid() and public.dv_role(t.unit_id) = 'member')) then raise exception 'Немає права переносити цю задачу'; end if;
  if t.repeat <> 'none' then raise exception 'Повторювану задачу не переносять: змініть розклад або закрийте її'; end if;
  if t.status <> 'active' then raise exception 'Перенести можна лише активну задачу'; end if;
  if p_date is null then raise exception 'Вкажіть нову дату'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'Вкажіть причину перенесення'; end if;
  update public.dv_tasks set date_from = p_date where id = p_task;
  insert into public.dv_comments(unit_id, task_id, author_id, body)
  values (t.unit_id, p_task, public.dv_uid(), left('↪ Перенесено з ' || to_char(t.date_from, 'DD.MM.YYYY') || ' на ' || to_char(p_date, 'DD.MM.YYYY') || '. Причина: ' || btrim(p_reason), 2000));
end $$;
-- Передача задачі іншому виконавцю (лише керівник), причина обов'язкова; null = усім
create or replace function public.dv_task_reassign(p_task bigint, p_assignee text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t public.dv_tasks%rowtype; v_old text; v_new text;
begin
  select * into t from public.dv_tasks where id = p_task;
  if not found then raise exception 'Задачу не знайдено'; end if;
  if not public.dv_is_boss(t.unit_id) then raise exception 'Передавати задачі може лише керівник'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'Вкажіть причину передачі'; end if;
  select coalesce(name, id) into v_old from public.users where id = t.assignee_id;
  select coalesce(name, id) into v_new from public.users where id = p_assignee;
  update public.dv_tasks set assignee_id = p_assignee where id = p_task;
  insert into public.dv_comments(unit_id, task_id, author_id, body)
  values (t.unit_id, p_task, public.dv_uid(), left('⇄ Передано: ' || coalesce(v_old, 'усім') || ' → ' || coalesce(v_new, 'усім') || '. Причина: ' || btrim(p_reason), 2000));
end $$;

revoke execute on function public.dv_unit_people(bigint), public.dv_candidates(bigint), public.dv_task_comments(bigint), public.dv_task_add_own(bigint,text,text,date),
  public.dv_task_move(bigint,date,text), public.dv_task_reassign(bigint,text,text) from public, anon;
grant execute on function public.dv_unit_people(bigint), public.dv_candidates(bigint), public.dv_task_comments(bigint), public.dv_task_add_own(bigint,text,text,date),
  public.dv_task_move(bigint,date,text), public.dv_task_reassign(bigint,text,text) to authenticated;
