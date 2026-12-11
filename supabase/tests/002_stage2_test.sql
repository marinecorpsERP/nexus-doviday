-- Тест етапу 2: перенесення/передача з причиною, коментарі, видимість, охоронні тригери.
-- Усе в одній транзакції й закінчується RAISE EXCEPTION (відкат) — тестові дані не лишаються.
do $$
declare
  m text; me text; x text; xe text; y text; ye text; z text; ze text;
  u bigint; t_x bigint; t_y bigint; t_own bigint; n int; ok boolean; res text[] := '{}'; d date;
begin
  select id,email into m,me from users where active and role in ('admin','manager') and email is not null order by id limit 1;
  select id,email into x,xe from users where active and role='member' and email is not null and id<>m order by id limit 1;
  select id,email into y,ye from users where active and role='member' and email is not null and id not in (m,x) order by id limit 1;
  select id,email into z,ze from users where active and email is not null and id not in (m,x,y) order by id limit 1;

  perform set_config('request.jwt.claims', json_build_object('email', me, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  u := public.dv_create_unit('ТЕСТ2', 'empty', null);
  insert into dv_members(unit_id,user_id,role) values (u,x,'member'),(u,y,'member');
  insert into dv_tasks(unit_id,assignee_id,title,date_from) values (u,x,'для X','2026-12-20') returning id into t_x;
  insert into dv_tasks(unit_id,assignee_id,title,date_from) values (u,y,'для Y','2026-12-20') returning id into t_y;
  ok := false; begin insert into dv_tasks(unit_id,assignee_id,title) values (u,z,'чужий'); exception when others then ok := true; end;
  res := array_append(res, '1. виконавець не з підрозділу відхилено (true): ' || ok);
  ok := false; begin insert into dv_tasks(unit_id,title,repeat) values (u,'тижневе','weekly'); exception when others then ok := true; end;
  res := array_append(res, '2. weekly без дня тижня відхилено (true): ' || ok);
  ok := false; begin insert into dv_tasks(unit_id,title,date_from,date_to) values (u,'дати','2026-12-20','2026-12-01'); exception when others then ok := true; end;
  res := array_append(res, '3. date_to раніше date_from відхилено (true): ' || ok);
  ok := false; begin update dv_members set role='member' where unit_id=u and user_id=m; exception when others then ok := true; end;
  res := array_append(res, '4. останнього керівника не можна понизити (true): ' || ok);
  select count(*) into n from dv_unit_people(u); res := array_append(res, '5. керівник бачить людей (3): ' || n);
  select count(*) into n from dv_candidates(u); res := array_append(res, '6. кандидати для керівника (>=0, без учасників): ' || (n >= 0));

  perform set_config('request.jwt.claims', json_build_object('email', xe, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_unit_people(u); res := array_append(res, '7. учасник бачить людей — лише себе (1): ' || n);
  select count(*) into n from dv_candidates(u); res := array_append(res, '8. учасник не бачить кандидатів (0): ' || n);
  ok := false; begin perform dv_task_move(t_x, '2026-12-25', ' '); exception when others then ok := true; end;
  res := array_append(res, '9. перенесення без причини відхилено (true): ' || ok);
  perform dv_task_move(t_x, '2026-12-25', 'немає даних');
  select date_from into d from dv_tasks where id=t_x; res := array_append(res, '10. дату перенесено (2026-12-25): ' || d);
  select count(*) into n from dv_task_comments(t_x); res := array_append(res, '11. коментар-історія створено (1): ' || n);
  ok := false; begin perform dv_task_move(t_y, '2026-12-25', 'хочу'); exception when others then ok := true; end;
  res := array_append(res, '12. чужу задачу переносити не можна (true): ' || ok);
  select count(*) into n from dv_task_comments(t_y); res := array_append(res, '13. чужі коментарі не видно (0): ' || n);
  ok := false; begin perform dv_task_reassign(t_x, y, 'бо так'); exception when others then ok := true; end;
  res := array_append(res, '14. учасник не передає задачі (true): ' || ok);
  t_own := dv_task_add_own(u, 'моя справа', '', current_date);
  select count(*) into n from dv_tasks where id=t_own and kind='own' and assignee_id=x; res := array_append(res, '15. власна задача (1): ' || n);

  perform set_config('request.jwt.claims', json_build_object('email', me, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  perform dv_task_reassign(t_x, y, 'відпустка');
  select count(*) into n from dv_tasks where id=t_x and assignee_id=y; res := array_append(res, '16. керівник передав задачу (1): ' || n);
  select count(*) into n from dv_task_comments(t_x); res := array_append(res, '17. історія: перенесення + передача (2): ' || n);

  if ze is not null then
    perform set_config('request.jwt.claims', json_build_object('email', ze, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into n from dv_unit_people(u); res := array_append(res, '18. сторонній не бачить людей (0): ' || n);
    ok := false; begin perform dv_task_add_own(u, 'зайшов', '', current_date); exception when others then ok := true; end;
    res := array_append(res, '19. сторонній не додає задач (true): ' || ok);
  end if;
  execute 'reset role';
  raise exception E'РЕЗУЛЬТАТИ (відкат):\n%', array_to_string(res, E'\n');
end $$;
