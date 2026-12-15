-- Durable generation results and fenced, bounded grading retries.
create table komektap.generation_jobs (
  request_id uuid primary key,
  teacher uuid not null references komektap.teachers(user_id) on delete cascade,
  input_hash bytea not null,
  lease_id uuid not null default gen_random_uuid(),
  claimed_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 1 check (attempts between 1 and 2),
  status text not null default 'claimed' check (status in ('claimed','completed','failed')),
  http_status integer,
  result jsonb
);
alter table komektap.generation_jobs enable row level security;
revoke all on komektap.generation_jobs from public, anon, authenticated;
create index generation_jobs_teacher_time on komektap.generation_jobs(teacher,claimed_at);

create or replace function public.komektap_generation_begin(p_request uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing komektap.generation_jobs; owner_id uuid := auth.uid(); token uuid;
  fingerprint bytea; tries integer;
begin
  if owner_id is null or not public.komektap_is_teacher() then raise exception 'Teacher required'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or pg_column_size(p_input)>130000 then
    raise exception 'Invalid input'; end if;
  if not exists(select 1 from komektap.classes where id=(p_input->>'classId')::uuid
    and teacher=owner_id and archived_at is null) then raise exception 'Class unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 740127));
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 740126));
  fingerprint := extensions.digest(p_input::text,'sha256');
  select * into existing from komektap.generation_jobs where request_id=p_request for update;
  if found then
    if existing.teacher<>owner_id or existing.input_hash<>fingerprint then
      return jsonb_build_object('status','conflict'); end if;
    if existing.status in ('completed','failed') then
      return jsonb_build_object('status',existing.status,'http_status',existing.http_status,'result',existing.result); end if;
    if existing.claimed_at>clock_timestamp()-interval '120 seconds' then
      return jsonb_build_object('status','running'); end if;
    if existing.attempts>=2 then
      update komektap.generation_jobs set status='failed',http_status=503,
        result='{"error":"Генерация үзілді. Қайта бастаңыз.","code":"generation_expired","retryable":false}'::jsonb
        where request_id=p_request;
      return jsonb_build_object('status','failed','http_status',503,
        'result','{"error":"Генерация үзілді. Қайта бастаңыз.","code":"generation_expired","retryable":false}'::jsonb);
    end if;
  end if;
  -- Lock the shared pool after the per-request/teacher locks. Limit is global, not per Edge instance.
  perform pg_advisory_xact_lock(740126,11);
  if exists(select 1 from komektap.ai_provider_health where provider='openai' and blocked_until>clock_timestamp()) then
    return jsonb_build_object('status','paused'); end if;
  if (select count(*) from komektap.generation_jobs where status='claimed'
      and claimed_at>clock_timestamp()-interval '120 seconds')>=2
    or exists(select 1 from komektap.generation_jobs where teacher=owner_id and status='claimed'
      and claimed_at>clock_timestamp()-interval '120 seconds') then
    return jsonb_build_object('status','busy'); end if;
  if not public.komektap_generation_quota() then return jsonb_build_object('status','limited'); end if;
  token:=gen_random_uuid(); tries:=coalesce(existing.attempts,0)+1;
  insert into komektap.generation_jobs(request_id,teacher,input_hash,lease_id,attempts)
    values(p_request,owner_id,fingerprint,token,tries)
    on conflict(request_id) do update set lease_id=token,attempts=tries,claimed_at=clock_timestamp();
  -- Expire only this teacher's old completed drafts; no prompts are stored here.
  delete from komektap.generation_jobs where teacher=owner_id
    and claimed_at<clock_timestamp()-interval '7 days' and status<>'claimed';
  return jsonb_build_object('status','claimed','request_id',p_request,'lease_id',token);
end $$;

create or replace function public.komektap_generation_finish(p_request uuid,p_lease uuid,p_status integer,p_result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if auth.uid() is null then return false; end if;
  if p_status is null or p_status not between 200 and 599 or p_status between 300 and 399
    or jsonb_typeof(p_result) is distinct from 'object'
    or pg_column_size(p_result)>520000 then raise exception 'Invalid result'; end if;
  update komektap.generation_jobs set status=case when p_status=200 then 'completed' else 'failed' end,
    http_status=p_status,result=p_result where request_id=p_request and lease_id=p_lease
    and teacher=auth.uid() and status='claimed';
  get diagnostics changed=row_count;
  return changed=1;
end $$;
revoke all on function public.komektap_generation_begin(uuid,jsonb) from public,anon;
revoke all on function public.komektap_generation_finish(uuid,uuid,integer,jsonb) from public,anon;
grant execute on function public.komektap_generation_begin(uuid,jsonb) to authenticated;
grant execute on function public.komektap_generation_finish(uuid,uuid,integer,jsonb) to authenticated;

alter table komektap.ai_grading_jobs add column attempts integer not null default 1 check (attempts between 1 and 3);
alter table komektap.ai_grading_jobs add column lease_id uuid not null default gen_random_uuid();
alter table komektap.ai_grading_jobs add column retry_at timestamptz;
create table komektap.ai_grading_usage(day date primary key,attempts integer not null check(attempts>=0));
alter table komektap.ai_grading_usage enable row level security;
revoke all on komektap.ai_grading_usage from public,anon,authenticated;
insert into komektap.ai_grading_usage(day,attempts)
  select (claimed_at at time zone 'Asia/Qyzylorda')::date,count(*) from komektap.ai_grading_jobs group by 1;

create table komektap.ai_provider_health (
  provider text primary key, blocked_until timestamptz not null, error_code text not null
);
alter table komektap.ai_provider_health enable row level security;
revoke all on komektap.ai_provider_health from public,anon,authenticated;

create or replace function public.komektap_ai_claim(p_teacher uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job record; token uuid; tries integer; today date := (now() at time zone 'Asia/Qyzylorda')::date;
begin
  if p_teacher is not null and not exists(select 1 from komektap.teachers where user_id=p_teacher) then return null; end if;
  perform pg_advisory_xact_lock(740126,10);
  update komektap.ai_grading_jobs set status='failed',error_code='worker_expired',finished_at=clock_timestamp()
    where status='claimed' and attempts>=3 and claimed_at<clock_timestamp()-interval '120 seconds';
  if p_teacher is null and exists(select 1 from komektap.ai_provider_health where provider='openai'
    and blocked_until>clock_timestamp()) then return null; end if;
  -- Reserve one worker for grading, independently of the generation pool.
  if exists(select 1 from komektap.ai_grading_jobs where status='claimed'
    and claimed_at>clock_timestamp()-interval '120 seconds') then return null; end if;
  if coalesce((select attempts from komektap.ai_grading_usage where day=today),0)>=30
    or coalesce((select sum(attempts) from komektap.ai_grading_usage where day>=date_trunc('month',today)::date),0)>=300
    then return null; end if;
  select h.id,w.student,h.topic,h.rule,h.format,h.questions,h.marking_key,w.answers,
    coalesce(j.attempts,0)+1 as next_attempt into job
    from komektap.homework h join komektap.classes c on c.id=h.class_id
    join komektap.work w on w.homework_id=h.id
    left join komektap.ai_grading_jobs j on j.homework_id=h.id and j.student=w.student
    where (p_teacher is null or c.teacher=p_teacher)
      and c.archived_at is null and h.archived_at is null
      and (h.format='example' or h.ai_feedback) and h.closes<=clock_timestamp()
      and w.answers<>'{}'::jsonb and jsonb_array_length(h.questions) between 1 and 30
      and not exists(select 1 from komektap.results r where r.homework_id=h.id and r.student=w.student)
      and (j.homework_id is null or (j.attempts<3 and
        ((j.status='failed' and (j.retry_at<=clock_timestamp() or (p_teacher is not null and j.retry_at is null)))
          or (j.status='claimed' and j.claimed_at<clock_timestamp()-interval '120 seconds'))))
    order by h.closes,h.id,w.student limit 1;
  if not found then return null; end if;
  token:=gen_random_uuid(); tries:=job.next_attempt;
  insert into komektap.ai_grading_jobs(homework_id,student,lease_id,attempts)
    values(job.id,job.student,token,tries) on conflict(homework_id,student) do update
    set lease_id=token,attempts=tries,status='claimed',claimed_at=clock_timestamp(),
      finished_at=null,error_code=null,retry_at=null;
  insert into komektap.ai_grading_usage(day,attempts) values(today,1)
    on conflict(day) do update set attempts=komektap.ai_grading_usage.attempts+1;
  return jsonb_build_object('homework_id',job.id,'student',job.student,'lease_id',token,'attempts',tries,
    'topic',left(job.topic,160),'rule',left(job.rule,3000),'format',job.format,
    'questions',job.questions,'marking_key',job.marking_key,'answers',job.answers);
end $$;

create or replace function public.komektap_ai_finish_claim(p_homework uuid,p_student uuid,p_lease uuid,
  p_score numeric,p_feedback jsonb,p_error text default null,p_retry_seconds integer default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if p_error is null and (p_score is null or p_score<0 or p_score>10
    or jsonb_typeof(p_feedback) is distinct from 'array'
    or jsonb_array_length(p_feedback) not between 1 and 30
    or pg_column_size(p_feedback)>520000) then raise exception 'Invalid AI result'; end if;
  update komektap.ai_grading_jobs set status=case when p_error is null then 'completed' else 'failed' end,
    finished_at=clock_timestamp(),error_code=left(p_error,80),
    retry_at=case when p_error is not null and p_retry_seconds is not null and attempts<3
      then clock_timestamp()+make_interval(secs=>greatest(10,least(p_retry_seconds,86400))) else null end
    where homework_id=p_homework and student=p_student and lease_id=p_lease and status='claimed';
  get diagnostics changed=row_count;
  if changed<>1 then return false; end if;
  if p_error in ('billing_limit','provider_auth','model_unavailable','provider_configuration','rate_limit') then
    insert into komektap.ai_provider_health(provider,blocked_until,error_code)
      values('openai',clock_timestamp()+make_interval(secs=>case when p_error='rate_limit'
        then greatest(30,least(coalesce(p_retry_seconds,30),86400)) else 900 end),p_error)
      on conflict(provider) do update set blocked_until=excluded.blocked_until,error_code=excluded.error_code;
  end if;
  if p_error is null then
    insert into komektap.results(homework_id,student,score,feedback)
      values(p_homework,p_student,round(p_score,1),p_feedback) on conflict do nothing;
  end if;
  return true;
end $$;
revoke all on function public.komektap_ai_finish_claim(uuid,uuid,uuid,numeric,jsonb,text,integer) from public,anon,authenticated;
grant execute on function public.komektap_ai_finish_claim(uuid,uuid,uuid,numeric,jsonb,text,integer) to service_role;
-- The new worker uses fenced completion. Keep the old signature during rolling deployment only.
