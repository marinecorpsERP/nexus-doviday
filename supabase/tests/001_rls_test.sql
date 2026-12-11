-- Тест прав (RLS). Запускати в SQL Editor: усе виконується в одній транзакції й завершується RAISE EXCEPTION (відкат),
-- тому тестові дані не лишаються. Очікувані значення вказані в дужках кожного рядка результату.
do $$
declare
  a text; m text; x text; y text; ae text; me text; xe text; ye text;
  u bigint; t_x bigint; t_y bigint; r_x bigint; r_m bigint;
  res text[] := '{}'; n int; ok boolean;
begin
  select id,email into a,ae from users where active and role='admin' and email is not null order by id limit 1;
  select id,email into m,me from users where active and role='manager' and email is not null order by id limit 1;
  select id,email into x,xe from users where active and role='member' and email is not null order by id limit 1;
  select id,email into y,ye from users where active and role='member' and email is not null and id<>x order by id limit 1;
  if m is null then m := a; me := ae; end if;

  perform set_config('request.jwt.claims', json_build_object('email', me, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  u := public.dv_create_unit('ТЕСТ', 'blocks10', null);
  select count(*) into n from dv_categories where unit_id=u; res := array_append(res, '1. категорій у шаблоні (11): ' || n);
  select count(*) into n from dv_members where unit_id=u and role='head'; res := array_append(res, '2. творець — head (1): ' || n);
  insert into dv_members(unit_id,user_id,role) values (u,x,'member');
  insert into dv_tasks(unit_id,assignee_id,title) values (u,x,'для X') returning id into t_x;
  insert into dv_tasks(unit_id,assignee_id,title) values (u,null,'для всіх');
  insert into dv_tasks(unit_id,assignee_id,title) values (u,y,'для Y') returning id into t_y;
  execute 'reset role';
  insert into dv_reports(unit_id,user_id,day) values (u,x,current_date) returning id into r_x;
  insert into dv_reports(unit_id,user_id,day) values (u,m,current_date) returning id into r_m;

  perform set_config('request.jwt.claims', json_build_object('email', xe, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_units; res := array_append(res, '3. X бачить підрозділів (1): ' || n);
  select count(*) into n from dv_tasks where unit_id=u; res := array_append(res, '4. X бачить задач — своя + спільна (2): ' || n);
  select count(*) into n from dv_members where unit_id=u; res := array_append(res, '5. X бачить учасників (1): ' || n);
  select count(*) into n from dv_reports where unit_id=u; res := array_append(res, '6. X бачить звітів (1): ' || n);
  ok := false; begin insert into dv_tasks(unit_id,assignee_id,title) values (u,x,'сам'); exception when others then ok := true; end; res := array_append(res, '7. X не створює задачу напряму (true): ' || ok);
  ok := false; begin insert into dv_members(unit_id,user_id,role) values (u,y,'member'); exception when others then ok := true; end; res := array_append(res, '8. X не додає учасників (true): ' || ok);
  update dv_units set name='злам' where id=u; get diagnostics n = row_count; res := array_append(res, '9. X змінив підрозділів (0): ' || n);
  ok := false; begin insert into dv_report_blocks(report_id,category_id,text) select r_x, id, 'x' from dv_categories where unit_id=u limit 1; exception when others then ok := true; end; res := array_append(res, '10. X не пише блоки напряму (true): ' || ok);
  ok := false; begin perform public.dv_create_unit('мій', 'empty', null); exception when others then ok := true; end; res := array_append(res, '11. X не створює підрозділи (true): ' || ok);
  select count(*) into n from public.dv_people(); res := array_append(res, '12. X бачить список людей (0): ' || n);
  insert into dv_comments(unit_id,task_id,author_id,body) values (u,t_x,x,'коментар'); res := array_append(res, '13. X коментує свою задачу: ок');
  ok := false; begin insert into dv_comments(unit_id,task_id,author_id,body) values (u,t_y,x,'чужа'); exception when others then ok := true; end; res := array_append(res, '14. X не коментує чужу задачу (true): ' || ok);
  ok := false; begin insert into dv_comments(unit_id,task_id,author_id,body) values (u,t_x,m,'від імені іншого'); exception when others then ok := true; end; res := array_append(res, '15. не можна писати від чужого імені (true): ' || ok);
  ok := false; begin perform count(*) from users; exception when others then ok := true; end; res := array_append(res, '16. X не читає users напряму (true): ' || ok);
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('email', ye, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_units; res := array_append(res, '17. Y поза підрозділом бачить підрозділів (0): ' || n);
  select count(*) into n from dv_tasks; res := array_append(res, '18. Y бачить задач (0): ' || n);
  select count(*) into n from dv_reports; res := array_append(res, '19. Y бачить звітів (0): ' || n);
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('email', me, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_tasks where unit_id=u; res := array_append(res, '20. керівник бачить усі задачі (3): ' || n);
  select count(*) into n from dv_reports where unit_id=u; res := array_append(res, '21. керівник бачить усі звіти (2): ' || n);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('email', ae, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_reports where unit_id=u; res := array_append(res, '22. адмін бачить звіти (2): ' || n);
  execute 'reset role';

  execute 'set local role anon';
  ok := false; begin perform count(*) from dv_units; exception when others then ok := true; end; res := array_append(res, '23. анонім не читає dv_units (true): ' || ok);
  ok := false; begin perform public.dv_people(); exception when others then ok := true; end; res := array_append(res, '24. анонім не викликає dv_people (true): ' || ok);
  execute 'reset role';
  raise exception E'РЕЗУЛЬТАТИ:\n%', array_to_string(res, E'\n');
end $$;
