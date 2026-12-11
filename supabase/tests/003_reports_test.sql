-- Тест етапу 3: доповідь дня, вікно дат, результати, історія, видимість, аналітика. Транзакція з відкатом (RAISE EXCEPTION).
do $$
declare
  m text; me text; x text; xe text; y text; ye text; z text; ze text; u bigint; cat1 bigint; t_all bigint; t_today bigint; t_over bigint; rep bigint;
  n int; ok boolean; res text[] := '{}'; s text; d date; tdy date := public.dv_today(); a record;
begin
  select id,email into m,me from users where active and role in ('admin','manager') and email is not null order by id limit 1;
  select id,email into x,xe from users where active and role='member' and email is not null and id<>m order by id limit 1;
  select id,email into y,ye from users where active and role='member' and email is not null and id not in (m,x) order by id limit 1;
  select id,email into z,ze from users where active and email is not null and id not in (m,x,y) order by id limit 1;

  perform set_config('request.jwt.claims', json_build_object('email', me, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  u := public.dv_create_unit('ТЕСТ3', 'blocks10', null);
  update dv_settings set value='1,2,3,4,5,6,7' where unit_id=u and key='work_days';
  select id into cat1 from dv_categories where unit_id=u order by sort limit 1;
  insert into dv_members(unit_id,user_id,role) values (u,x,'member'),(u,y,'member');
  insert into dv_tasks(unit_id,assignee_id,title,repeat,date_from) values (u,null,'щоденна',  'daily', tdy-10) returning id into t_all;
  insert into dv_tasks(unit_id,assignee_id,title,date_from) values (u,x,'на сьогодні', tdy) returning id into t_today;
  insert into dv_tasks(unit_id,assignee_id,title,date_from) values (u,x,'прострочена', tdy-1) returning id into t_over;

  perform set_config('request.jwt.claims', json_build_object('email', xe, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_plan(u, x, tdy); res := array_append(res, '1. план учасника (3): ' || n);
  select count(*) into n from dv_plan(u, x, tdy) where overdue; res := array_append(res, '2. з них прострочених (1): ' || n);
  ok := false; begin perform dv_report_save(u, tdy+1, '[]', '[]', false); exception when others then ok := true; end; res := array_append(res, '3. майбутня дата відхилена (true): ' || ok);
  ok := false; begin perform dv_report_save(u, tdy-5, '[]', '[]', false); exception when others then ok := true; end; res := array_append(res, '4. глибше за «заднім числом» відхилено (true): ' || ok);
  ok := false; begin perform dv_report_save(u, tdy, json_build_array(json_build_object('category_id', cat1, 'text','ок','links', json_build_array('ftp://bad')))::jsonb, '[]', false); exception when others then ok := true; end; res := array_append(res, '5. некоректне посилання відхилено (true): ' || ok);
  ok := false; begin perform dv_report_save(u, tdy, json_build_array(json_build_object('category_id', 0, 'text','x'))::jsonb, '[]', false); exception when others then ok := true; end; res := array_append(res, '6. невідомий блок відхилено (true): ' || ok);
  rep := dv_report_save(u, tdy, json_build_array(json_build_object('category_id', cat1, 'text','Зробив справи','links', json_build_array('https://example.org/a')))::jsonb, '[]', false);
  select count(*) into n from dv_reports where id=rep and status='draft'; res := array_append(res, '7. чернетка збережена (1): ' || n);
  ok := false; begin perform dv_report_save(u, tdy, '[]', '[]', true); exception when others then ok := true; end; res := array_append(res, '8. здача без результатів відхилена (true): ' || ok);
  ok := false; begin perform dv_report_save(u, tdy, '[]', json_build_array(json_build_object('task_id', t_today,'result','part'))::jsonb, false); exception when others then ok := true; end; res := array_append(res, '9. «частково» без пояснення відхилено (true): ' || ok);
  ok := false; begin perform dv_report_save(u, tdy, '[]', json_build_array(json_build_object('task_id', t_over,'result','moved','moved_to', tdy, 'note','бо'))::jsonb, false); exception when others then ok := true; end; res := array_append(res, '10. перенос на сьогодні/в минуле відхилено (true): ' || ok);
  ok := false; begin perform dv_report_save(u, tdy, '[]', json_build_array(json_build_object('task_id', 999999,'result','done'))::jsonb, false); exception when others then ok := true; end; res := array_append(res, '11. задача не з плану відхилена (true): ' || ok);
  perform dv_report_save(u, tdy, '[]', json_build_array(
     json_build_object('task_id', t_all,'result','done'),
     json_build_object('task_id', t_today,'result','part','note','встиг половину'),
     json_build_object('task_id', t_over,'result','moved','moved_to', tdy+2,'note','чекаю документи'))::jsonb, true);
  select status into s from dv_reports where id=rep; res := array_append(res, '12. здано (submitted): ' || s);
  select date_from into d from dv_tasks where id=t_over; res := array_append(res, '13. прострочену перенесено на +2 дні (true): ' || (d = tdy+2));
  select count(*) into n from dv_plan(u, x, tdy); res := array_append(res, '14. план після переносу (2): ' || n);
  perform dv_report_save(u, tdy, json_build_array(json_build_object('category_id', cat1, 'text','Зробив справи і ще дещо','links', json_build_array('https://example.org/a')))::jsonb, '[]', true);
  select count(*) into n from dv_report_history(rep); res := array_append(res, '15. правка поданої доповіді в історії (1): ' || n);
  select count(*) into n from dv_report_comments(rep); res := array_append(res, '16. коментарі до доповіді (0): ' || n);

  perform set_config('request.jwt.claims', json_build_object('email', ye, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_reports where user_id=x; res := array_append(res, '17. інший учасник не бачить чужих доповідей (0): ' || n);
  select count(*) into n from dv_plan(u, x, tdy); res := array_append(res, '18. інший учасник не бачить чужий план (0): ' || n);
  select count(*) into n from dv_report_history(rep); res := array_append(res, '19. інший учасник не бачить історію (0): ' || n);
  select count(*) into n from dv_analytics(u, tdy-7, tdy); res := array_append(res, '20. учасник не бачить аналітики (0): ' || n);

  perform set_config('request.jwt.claims', json_build_object('email', me, 'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from dv_plan(u, x, tdy); res := array_append(res, '21. керівник бачить план учасника (2): ' || n);
  select count(*) into n from dv_reports where id=rep; res := array_append(res, '22. керівник бачить доповідь (1): ' || n);
  ok := false; begin perform dv_report_save(u, tdy, '[]', '[]', false); exception when others then ok := true; end; res := array_append(res, '23. керівник не подає доповідей (true): ' || ok);
  select * into a from dv_analytics(u, tdy-7, tdy) where user_id = x;
  res := array_append(res, '24. аналітика X: подано 1, готово 1, частково 1, не зроблено 0, перенесено 1, блоків 1 → ' || a.submitted || ',' || a.done || ',' || a.part || ',' || a.undone || ',' || a.moved || ',' || a.blocks_filled);
  select count(*) into n from dv_analytics(u, tdy-7, tdy); res := array_append(res, '25. рядків аналітики (2 учасники): ' || n);

  if ze is not null then
    perform set_config('request.jwt.claims', json_build_object('email', ze, 'role','authenticated')::text, true);
    execute 'set local role authenticated';
    ok := false; begin perform dv_report_save(u, tdy, '[]', '[]', false); exception when others then ok := true; end; res := array_append(res, '26. сторонній не подає доповідь (true): ' || ok);
    select count(*) into n from dv_analytics(u, tdy-7, tdy); res := array_append(res, '27. сторонній не бачить аналітики (0): ' || n);
  end if;
  execute 'reset role';
  raise exception E'РЕЗУЛЬТАТИ (відкат):\n%', array_to_string(res, E'\n');
end $$;
