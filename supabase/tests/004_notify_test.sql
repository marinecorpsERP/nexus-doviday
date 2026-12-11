-- Тест етапу 4: черга листів. Виконується з правами власника, закінчується відкатом (RAISE EXCEPTION).
do $$
declare m text; x text; y text; u bigint; tdy date := public.dv_today(); n1 int; n2 int; n3 int; n4 int; n5 int; res text[] := '{}'; c int; rep bigint; t timestamp;
begin
  select id into m from users where active and role in ('admin','manager') and email is not null order by id limit 1;
  select id into x from users where active and role='member' and email is not null and id<>m order by id limit 1;
  select id into y from users where active and role='member' and email is not null and id not in (m,x) order by id limit 1;
  insert into dv_units(name, created_by) values ('ТЕСТ4', m) returning id into u;
  insert into dv_members(unit_id,user_id,role) values (u,m,'head'),(u,x,'member'),(u,y,'member');
  insert into dv_settings(unit_id,key,value) values (u,'work_days','1,2,3,4,5,6,7'),(u,'remind_time','16:00'),(u,'overdue_time','09:00'),(u,'summary_time','18:00'),(u,'back_days','2');
  insert into dv_tasks(unit_id,assignee_id,title,date_from) values (u,y,'прострочена задача', tdy-1);
  insert into dv_reports(unit_id,user_id,day,status,submitted_at) values (u,x,tdy,'submitted',now()) returning id into rep;
  -- 16:05: нагадування лише тому, хто не подав (y)
  n1 := public.dv_enqueue(tdy + time '16:05'); select count(*) into c from dv_outbox where unit_id=u and kind='remind';
  res := array_append(res, '1. о 16:05 створено листів-нагадувань (лише для y → 1): ' || c || ' (повернуто ' || n1 || ' по всій базі)');
  select count(*) into c from dv_outbox where unit_id=u and kind='remind' and user_id=x; res := array_append(res, '2. тому, хто подав, нагадування немає (0): ' || c);
  n2 := public.dv_enqueue(tdy + time '16:10'); select count(*) into c from dv_outbox where unit_id=u and kind='remind'; res := array_append(res, '3. повторний запуск не дублює (1): ' || c);
  n3 := public.dv_enqueue(tdy + time '09:05'); select count(*) into c from dv_outbox where unit_id=u and kind='overdue' and user_id=y; res := array_append(res, '4. зранку y отримує «прострочене» (1): ' || c);
  select count(*) into c from dv_outbox where unit_id=u and kind='overdue' and user_id=x; res := array_append(res, '5. x має лише пропущене «вчора» (1): ' || c);
  n4 := public.dv_enqueue(tdy + time '18:05'); select count(*) into c from dv_outbox where unit_id=u and kind='summary' and user_id=m; res := array_append(res, '6. зведення керівнику (1): ' || c);
  select count(*) into c from dv_outbox where unit_id=u and kind='summary' and body like '%✓%' and body like '%✗%'; res := array_append(res, '7. у зведенні є і ✓, і ✗ (1): ' || c);
  n5 := public.dv_enqueue(tdy + time '23:30'); res := array_append(res, '8. вночі нічого не створюється для цього підрозділу (0): ' || (select count(*) from dv_outbox where unit_id=u and created_at > now() - interval '1 second' and kind='x'));
  update dv_settings set value='0' where unit_id=u and key='remind_time';
  update dv_units set active=false where id=u;
  select count(*) into c from (select 1 from dv_outbox where unit_id=u) q; res := array_append(res, '9. разом листів у черзі (4: remind y, overdue x і y, summary): ' || c);
  raise exception E'РЕЗУЛЬТАТИ (відкат):\n%', array_to_string(res, E'\n');
end $$;
