CREATE OR REPLACE FUNCTION komektap.grade_closed()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into komektap.work(homework_id,student,answers,revision,submitted)
  select h.id,s.student,'{}'::jsonb,0,null
  from komektap.homework h join komektap.students s on s.class_id=h.class_id
  where h.closes<=clock_timestamp()
  on conflict (homework_id,student) do nothing;

  insert into komektap.results(homework_id,student,score,feedback)
  select h.id,w.student,round(10*count(*) filter(where item.correct)::numeric/count(*),1),
    jsonb_agg(jsonb_build_object(
      'question',item.prompt,'response',item.response,
      'answer',case when h.format<>'survey' then item.answer end,
      'explanation',case when item.response is null or btrim(item.response)=''
        then 'Жауап берілмеген. ' || coalesce(item.explanation,'')
        else item.explanation end,
      'correct',coalesce(item.correct,false)) order by item.ordinal)
  from komektap.work w join komektap.homework h on h.id=w.homework_id
  cross join lateral (
    select q->>'prompt' as prompt,w.answers->>(q->>'id') as response,
      h.marking_key->(q->>'id')->>'answer' as answer,
      h.marking_key->(q->>'id')->>'explanation' as explanation,
      case when h.format='survey' then (q->'choices') ? coalesce(w.answers->>(q->>'id'),'')
       else lower(trim(w.answers->>(q->>'id')))=lower(trim(h.marking_key->(q->>'id')->>'answer')) end as correct,
      ordinal
    from jsonb_array_elements(h.questions) with ordinality as question(q,ordinal)
  ) item
  where (h.closes<=clock_timestamp() or (h.closes='infinity'::timestamptz and w.submitted is not null))
    and (h.format<>'example' or w.answers='{}'::jsonb)
    and not exists(select 1 from komektap.results r where r.homework_id=h.id and r.student=w.student)
  group by h.id,w.student
  on conflict do nothing;
end $function$
;
CREATE OR REPLACE FUNCTION public.komektap_calendar()
 RETURNS TABLE(id uuid, topic text, opens timestamp with time zone, closes timestamp with time zone, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select h.id,h.topic,h.opens,h.closes,
    case when h.closes='infinity'::timestamptz and r.homework_id is not null then 'graded'
         when now()>=h.closes and r.homework_id is not null
           and w.submitted is null and coalesce(w.answers,'{}'::jsonb)='{}'::jsonb then 'missed'
         when now()>=h.closes and r.homework_id is not null then 'graded'
         when now()>=h.closes then 'closed'
         when now()<h.opens then 'scheduled'
         when w.submitted is not null then 'submitted'
         else 'open' end
  from komektap.students s
  join komektap.classes c on c.id=s.class_id and c.archived_at is null
  join komektap.homework h on h.class_id=s.class_id and h.archived_at is null
  left join komektap.work w on w.homework_id=h.id and w.student=s.student
  left join komektap.results r on r.homework_id=h.id and r.student=s.student
  where s.student=auth.uid() order by h.opens,h.id
$function$
;
CREATE OR REPLACE FUNCTION public.komektap_results()
 RETURNS TABLE(homework_id uuid, student uuid, topic text, score numeric, feedback jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select h.id,r.student,h.topic,r.score,r.feedback from komektap.results r join komektap.homework h on h.id=r.homework_id join komektap.classes c on c.id=h.class_id where (now()>=h.closes or h.closes='infinity'::timestamptz) and (r.student=auth.uid() or c.teacher=auth.uid() or exists(select from komektap.guardians g where g.class_id=c.id and g.student=r.student and g.guardian=auth.uid()))
$function$
;
CREATE OR REPLACE FUNCTION public.komektap_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform komektap.grade_closed();
  return coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object(
    'closes',case when h.closes='infinity'::timestamptz then w.submitted else h.closes end,'student_name',p.full_name,'confirmed',cf.confirmed_at is not null,
    'can_confirm',g.teacher=auth.uid(),
    'attempted',w.submitted is not null or w.answers<>'{}'::jsonb) order by h.closes desc)
  from public.komektap_results() r join komektap.homework h on h.id=r.homework_id
  join komektap.classes g on g.id=h.class_id
  join komektap.work w on w.homework_id=r.homework_id and w.student=r.student
  left join komektap.profiles p on p.user_id=r.student
  left join komektap.confirmations cf on cf.homework_id=r.homework_id and cf.student=r.student),'[]');
end $function$
;
create or replace function public.komektap_confirm(p_id uuid, p_student uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from komektap.homework h join komektap.classes c on c.id=h.class_id
  join komektap.results r on r.homework_id=h.id where h.id=p_id and r.student=p_student
  and c.teacher=auth.uid() and (now()>=h.closes or h.closes='infinity'::timestamptz)) then raise exception 'Нәтиже қолжетімсіз'; end if;
 insert into komektap.confirmations(homework_id,student,teacher) values(p_id,p_student,auth.uid())
 on conflict(homework_id,student) do nothing;
 return true;
end $$;
update komektap.homework set closes='infinity'::timestamptz
 where rule like 'Ойын бағыты · %' and archived_at is null and closes>clock_timestamp() and isfinite(closes);
