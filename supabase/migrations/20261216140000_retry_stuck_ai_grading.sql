-- Fix stuck AI grading (2026-12-16).
-- 1) pg_net default 5s timeout cut grade-examples mid-run, leaving jobs 'claimed' forever.
-- 2) Stale 'claimed' (>3 min) and 'failed' (>1 min) jobs are now retried, up to 5 attempts.
-- 3) After 5 failed attempts, grade_closed scores the work by the answer key so no student is left without a result.
alter table komektap.ai_grading_jobs add column if not exists attempts integer not null default 1;

create or replace function public.komektap_ai_claim(p_teacher uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare job record;
begin
  if p_teacher is not null and not exists(select 1 from komektap.teachers where user_id=p_teacher) then
    return null;
  end if;
  perform pg_advisory_xact_lock(740126,10);
  if (select count(*) from komektap.ai_grading_jobs where claimed_at >= date_trunc('day',now())) >= 30
     or (select count(*) from komektap.ai_grading_jobs where claimed_at >= date_trunc('month',now())) >= 300 then
    return null;
  end if;
  select h.id,w.student,h.topic,h.rule,h.format,h.questions,h.marking_key,w.answers into job
  from komektap.homework h join komektap.classes c on c.id=h.class_id
  join komektap.work w on w.homework_id=h.id
  where (p_teacher is null or c.teacher=p_teacher)
    and (h.format='example' or h.ai_feedback) and h.closes<=clock_timestamp()
    and w.answers<>'{}'::jsonb
    and jsonb_array_length(h.questions) between 1 and 30
    and not exists(select 1 from komektap.results r where r.homework_id=h.id and r.student=w.student)
    and not exists(select 1 from komektap.ai_grading_jobs j where j.homework_id=h.id and j.student=w.student
      and not (j.attempts<5 and (
        (j.status='claimed' and j.claimed_at<clock_timestamp()-interval '3 minutes')
        or (j.status='failed' and j.finished_at<clock_timestamp()-interval '1 minute'))))
  order by h.closes,h.id,w.student limit 1;
  if not found then return null; end if;
  insert into komektap.ai_grading_jobs(homework_id,student) values(job.id,job.student)
  on conflict (homework_id,student) do update set status='claimed',claimed_at=now(),finished_at=null,
    error_code=null,attempts=komektap.ai_grading_jobs.attempts+1;
  return jsonb_build_object('homework_id',job.id,'student',job.student,
    'topic',left(job.topic,160),'rule',left(job.rule,3000),
    'format',job.format,'questions',job.questions,'marking_key',job.marking_key,'answers',job.answers);
end $function$;

select cron.alter_job((select jobid from cron.job where jobname='komektap-ai-grading'), command := $c$
  select net.http_post(
    url:='https://edegkdrpanpdutbkrohq.supabase.co/functions/v1/grade-examples',
    headers:=jsonb_build_object(
      'Content-Type','application/json',
      'apikey',(select decrypted_secret from vault.decrypted_secrets where name='komektap_ai_anon_jwt'),
      'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='komektap_ai_anon_jwt'),
      'x-komektap-cron',(select decrypted_secret from vault.decrypted_secrets where name='komektap_ai_cron_token')),
    body:='{}'::jsonb,
    timeout_milliseconds:=150000);
$c$);

do $d$ declare src text; old text := $o$and (h.format<>'example' or w.answers='{}'::jsonb)$o$; begin
  src := pg_get_functiondef('komektap.grade_closed'::regproc);
  if position('attempts>=5' in src) > 0 then return; end if;
  src := replace(src, old, $n$and (h.format<>'example' or w.answers='{}'::jsonb
      or exists(select 1 from komektap.ai_grading_jobs j where j.homework_id=h.id and j.student=w.student
        and j.attempts>=5 and (j.status='failed' or j.claimed_at<clock_timestamp()-interval '5 minutes')))$n$);
  execute src;
end $d$;
