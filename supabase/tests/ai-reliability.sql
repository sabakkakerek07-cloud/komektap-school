-- Integration assertions execute in a rollback-only transaction, including all test submissions.
begin;
do $$
declare g record; req uuid:=gen_random_uuid(); pending uuid:=gen_random_uuid();
  payload jsonb; first jsonb; second jsonb; cached jsonb; before_usage integer; after_usage integer;
  old_lease uuid; denied boolean:=false; h komektap.homework; w komektap.work;
  fixture uuid:=gen_random_uuid(); claim jsonb; reclaimed jsonb; feedback jsonb;
begin
  select id,teacher into strict g from komektap.classes where archived_at is null limit 1;
  perform set_config('request.jwt.claim.sub',g.teacher::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',g.teacher,'role','authenticated')::text,true);
  insert into komektap.generation_usage(teacher,day,attempts)
    values(g.teacher,(now() at time zone 'Asia/Qyzylorda')::date,0)
    on conflict(teacher,day) do update set attempts=0;
  payload:=jsonb_build_object('classId',g.id,'topic','Тест','count',1,'format','Тест','mode','choice');
  first:=public.komektap_generation_begin(req,payload);
  if first->>'status'<>'claimed' then raise exception 'Generation was not claimed'; end if;
  second:=public.komektap_generation_begin(req,payload);
  if second->>'status'<>'running' then raise exception 'Duplicate generation was not fenced'; end if;
  select attempts into after_usage from komektap.generation_usage where teacher=g.teacher and day=(now() at time zone 'Asia/Qyzylorda')::date;
  if after_usage<>1 then raise exception 'Duplicate request consumed quota'; end if;
  if public.komektap_generation_finish(req,gen_random_uuid(),200,'{"rule":"wrong"}') then raise exception 'Wrong generation lease accepted'; end if;
  if not public.komektap_generation_finish(req,(first->>'lease_id')::uuid,200,'{"rule":"saved","questions":[]}') then raise exception 'Generation not saved'; end if;
  cached:=public.komektap_generation_begin(req,payload);
  if cached->>'status'<>'completed' or cached->'result'->>'rule'<>'saved' then raise exception 'Cached result was lost'; end if;
  if public.komektap_generation_finish(req,(first->>'lease_id')::uuid,200,'{"rule":"overwrite"}') then raise exception 'Saved result could be overwritten'; end if;
  if public.komektap_generation_begin(req,payload||'{"topic":"changed"}'::jsonb)->>'status'<>'conflict' then raise exception 'Changed input reused an identity'; end if;
  first:=public.komektap_generation_begin(pending,payload);
  update komektap.generation_jobs set claimed_at=clock_timestamp()-interval '3 minutes' where request_id=pending;
  second:=public.komektap_generation_begin(pending,payload);
  if first->>'lease_id'=second->>'lease_id' or second->>'status'<>'claimed' then raise exception 'Expired generation did not recover'; end if;
  if public.komektap_generation_finish(pending,(first->>'lease_id')::uuid,200,'{"rule":"stale"}') then raise exception 'Stale generator saved a result'; end if;
  update komektap.generation_jobs set claimed_at=clock_timestamp()-interval '3 minutes' where request_id=pending;
  if public.komektap_generation_begin(pending,payload)->>'status'<>'failed' then raise exception 'Generation exceeded its retry bound'; end if;
  if has_function_privilege('anon','public.komektap_generation_begin(uuid,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.komektap_ai_finish_claim(uuid,uuid,uuid,numeric,jsonb,text,integer)','EXECUTE')
    then raise exception 'Private worker access exposed'; end if;

  -- A synthetic homework reuses only relational keys; its content and all mutations are rolled back.
  select * into strict w from komektap.work limit 1;
  select * into strict h from komektap.homework where id=w.homework_id;
  h.id:=fixture; h.class_id:=g.id; h.topic:='Reliability rollback test'; h.rule:='Тест';
  h.opens:=clock_timestamp()-interval '3 minutes'; h.closes:=clock_timestamp()-interval '2 minutes';
  h.format:='example'; h.ai_feedback:=true; h.archived_at:=null;
  h.questions:='[{"id":"q1","prompt":"Сөйлем құра.","choices":null}]';
  h.marking_key:='{"q1":{"answer":"Бала оқиды.","explanation":"Етістікті қолдану."}}';
  insert into komektap.homework select h.*;
  w.homework_id:=fixture; w.answers:='{"q1":"Бала оқиды."}'; w.revision:=1; w.submitted:=clock_timestamp()-interval '2 minutes';
  insert into komektap.work select w.*;
  delete from komektap.ai_provider_health;
  delete from komektap.ai_grading_usage where day>=date_trunc('month',(now() at time zone 'Asia/Qyzylorda')::date)::date;
  claim:=public.komektap_ai_claim(g.teacher);
  if claim->>'homework_id' is distinct from fixture::text then raise exception 'Grading fixture not claimed'; end if;
  if public.komektap_ai_claim(g.teacher) is not null then raise exception 'Active grading lease claimed twice'; end if;
  if not public.komektap_ai_finish_claim(fixture,w.student,(claim->>'lease_id')::uuid,null,null,'provider_timeout',30) then raise exception 'Transient failure not saved'; end if;
  if public.komektap_ai_claim(g.teacher) is not null then raise exception 'Retry-After was ignored'; end if;
  update komektap.ai_grading_jobs set retry_at=clock_timestamp()-interval '1 second' where homework_id=fixture;
  reclaimed:=public.komektap_ai_claim(g.teacher);
  if (reclaimed->>'attempts')::integer<>2 or reclaimed->>'lease_id'=claim->>'lease_id' then raise exception 'Retry did not issue a fresh lease'; end if;
  feedback:='[{"question":"Сөйлем құра.","score":10,"explanation":"Дұрыс жауап."}]';
  if public.komektap_ai_finish_claim(fixture,w.student,(claim->>'lease_id')::uuid,10,feedback) then raise exception 'Old worker overwrote a retry'; end if;
  if not public.komektap_ai_finish_claim(fixture,w.student,(reclaimed->>'lease_id')::uuid,10,feedback) then raise exception 'Retry result not saved'; end if;
  if public.komektap_ai_finish_claim(fixture,w.student,(reclaimed->>'lease_id')::uuid,0,feedback) then raise exception 'Duplicate grading overwrote the score'; end if;
  if (select count(*) from komektap.results where homework_id=fixture and student=w.student)<>1 then raise exception 'Result was duplicated'; end if;
  if (select attempts from komektap.ai_grading_usage where day=(now() at time zone 'Asia/Qyzylorda')::date)<>2 then raise exception 'Retry usage was not counted'; end if;
end $$;
rollback;
select 'Generation caching, quota, leases, retry delay, score preservation and permissions passed; all fixtures rolled back.' as verification;
