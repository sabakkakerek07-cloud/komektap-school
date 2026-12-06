CREATE OR REPLACE FUNCTION public.komektap_publish(p_class uuid, p_topic text, p_rule text, p_opens timestamp with time zone, p_closes timestamp with time zone, p_questions jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  created uuid;
  prompts jsonb;
  solutions jsonb;
begin
  if not exists(select from komektap.classes where id=p_class and teacher=auth.uid()) then
    raise exception 'Сынып қолжетімсіз';
  end if;
  if coalesce(length(trim(p_topic)),0) not between 1 and 160
     or coalesce(length(trim(p_rule)),0) not between 1 and 10000
     or p_opens is null or not isfinite(p_closes) or p_closes is null or p_closes<=greatest(p_opens,now()) then
    raise exception 'Тақырыпты, ережені және уақытты тексеріңіз';
  end if;
  if jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'Сұрақ енгізіңіз'; end if;
  if jsonb_array_length(p_questions) not between 1 and 30 or pg_column_size(p_questions)>120000
     or exists(select from jsonb_array_elements(p_questions) q
       where coalesce(length(trim(q->>'prompt')),0) not between 1 and 2000
          or coalesce(length(trim(q->>'answer')),0) not between 1 and 2000
          or coalesce(length(trim(q->>'explanation')),0) not between 1 and 2000) then
    raise exception 'Сұрақтарды, жауаптарды және түсіндірмелерді тексеріңіз';
  end if;
  select jsonb_agg(jsonb_build_object('id',n::text,'prompt',trim(q->>'prompt')) order by n),
    jsonb_object_agg(n::text,jsonb_build_object('answer',trim(q->>'answer'),'explanation',trim(q->>'explanation')))
    into prompts,solutions from jsonb_array_elements(p_questions) with ordinality as items(q,n);
  insert into komektap.homework(class_id,topic,rule,opens,closes,questions,marking_key)
  values(p_class,trim(p_topic),trim(p_rule),p_opens,p_closes,prompts,solutions) returning id into created;
  return created;
end $function$
;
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
  where (h.closes<=clock_timestamp() or (h.rule like 'Ойын бағыты · %' and w.submitted is not null))
    and (h.format<>'example' or w.answers='{}'::jsonb)
    and not exists(select 1 from komektap.results r where r.homework_id=h.id and r.student=w.student)
  group by h.id,w.student
  on conflict do nothing;
end $function$
;
CREATE OR REPLACE FUNCTION public.komektap_results()
 RETURNS TABLE(homework_id uuid, student uuid, topic text, score numeric, feedback jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select h.id,r.student,h.topic,r.score,r.feedback from komektap.results r join komektap.homework h on h.id=r.homework_id join komektap.classes c on c.id=h.class_id where h.archived_at is null and c.archived_at is null and (now()>=h.closes or h.rule like 'Ойын бағыты · %') and (r.student=auth.uid() or c.teacher=auth.uid() or exists(select from komektap.guardians g where g.class_id=c.id and g.student=r.student and g.guardian=auth.uid()))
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
    'class_name',g.name||' · '||g.grade,'class_id',g.id,'opens',h.opens,'games',case when h.rule like 'Ойын бағыты · %' then (
select jsonb_agg(to_jsonb(z) order by first) from (
select min(i) first,min(split_part(split_part(split_part(h.rule,E'\n',1),' · ',2),',',i::int)) kind,
sum(a.errors) errors,round(100.0*count(*) filter(where w.answers->>(q->>'id')=h.marking_key->(q->>'id')->>'answer')/(count(*)+sum(a.errors)),1) pct
from jsonb_array_elements(h.questions) with ordinality t(q,i)
cross join lateral(select count(*) errors from komektap.game_attempts a where a.homework_id=h.id and a.student=r.student and a.question=q->>'id' and not a.correct)a
group by coalesce(nullif(split_part(split_part(split_part(h.rule,E'\n',2),' · ',2),',',i::int),''),i::text))z) end,'can_confirm',g.teacher=auth.uid(),
    'attempted',w.submitted is not null or w.answers<>'{}'::jsonb) order by h.closes desc)
  from public.komektap_results() r join komektap.homework h on h.id=r.homework_id
  join komektap.classes g on g.id=h.class_id
  join komektap.work w on w.homework_id=r.homework_id and w.student=r.student
  left join komektap.profiles p on p.user_id=r.student
  left join komektap.confirmations cf on cf.homework_id=r.homework_id and cf.student=r.student),'[]');
end $function$
;
CREATE OR REPLACE FUNCTION komektap.save_core(p_id uuid, p_revision integer, p_answers jsonb, p_submit boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h komektap.homework; actor uuid:=auth.uid(); next_revision integer;
begin
 if p_revision is null or p_revision<0 or p_submit is null or p_answers is null
    or jsonb_typeof(p_answers)<>'object' or pg_column_size(p_answers)>120000 then
   raise exception 'Жауап пішімі жарамсыз';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text||actor::text,0));
 select hw.* into h from komektap.homework hw
 join komektap.classes c on c.id=hw.class_id and c.archived_at is null
 join komektap.students s on s.class_id=hw.class_id
 where hw.id=p_id and hw.archived_at is null and s.student=actor for share of hw,s,c;
 if not found or clock_timestamp()<h.opens or clock_timestamp()>=h.closes then
   raise exception 'Тапсырма қолжетімсіз';
 end if;
 if p_revision=0 then
  insert into komektap.work values(p_id,actor,p_answers,1,case when p_submit then clock_timestamp() end)
  on conflict do nothing returning revision into next_revision;
 else
  update komektap.work set answers=p_answers,revision=revision+1,
    submitted=case when p_submit then clock_timestamp() end
  where homework_id=p_id and student=actor and submitted is null and revision=p_revision
  returning revision into next_revision;
 end if;
 if next_revision is null then raise exception 'Жұмыс күйін қайта жүктеңіз'; end if;
 return next_revision;
end $function$
;
revoke all on function komektap.save_core(uuid,integer,jsonb,boolean) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.komektap_game_attempt(p_id uuid, p_question text, p_move text, p_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  h komektap.homework;
  before_answers jsonb;
  matched boolean;
  revision integer;
begin
  if actor is null or p_question is null or p_move is null or length(p_move) not between 1 and 2000 then
    raise exception 'Ойын жауабы жарамсыз.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text||actor::text,0));
  select hw.* into h from komektap.homework hw
  join komektap.classes c on c.id=hw.class_id and c.archived_at is null
  join komektap.students s on s.class_id=hw.class_id and s.student=actor
  where hw.id=p_id and hw.archived_at is null and hw.rule like 'Ойын бағыты · %'
    and clock_timestamp()>=hw.opens and clock_timestamp()<hw.closes;
  if not found or not (h.marking_key ? p_question) then raise exception 'Ойын қолжетімсіз.'; end if;
  select w.answers into before_answers from komektap.work w where w.homework_id=p_id and w.student=actor and w.submitted is null;
  before_answers:=coalesce(before_answers,'{}'::jsonb);
  if before_answers ? p_question then raise exception 'Бұл сұраққа жауап берілген. Бетті жаңартып көріңіз.'; end if;
  matched := h.marking_key->p_question->>'answer'=p_move;
  if matched then before_answers:=jsonb_set(before_answers,array[p_question],to_jsonb(p_move),true); end if;
  revision:=komektap.save_core(p_id,p_revision,before_answers,false);
  insert into komektap.game_attempts values(p_id,actor,revision,p_question,p_move,matched);
  return jsonb_build_object('correct',matched,'revision',revision);
end $function$
;
CREATE OR REPLACE FUNCTION public.komektap_save(p_id uuid, p_revision integer, p_answers jsonb, p_submit boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h komektap.homework; actor uuid:=auth.uid(); next_revision integer;
begin
 if p_revision is null or p_revision<0 or p_submit is null or p_answers is null
    or jsonb_typeof(p_answers)<>'object' or pg_column_size(p_answers)>120000 then
   raise exception 'Жауап пішімі жарамсыз';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text||actor::text,0));
 select hw.* into h from komektap.homework hw
 join komektap.classes c on c.id=hw.class_id and c.archived_at is null
 join komektap.students s on s.class_id=hw.class_id
 where hw.id=p_id and hw.archived_at is null and s.student=actor for share of hw,s,c;
 if not found or clock_timestamp()<h.opens or clock_timestamp()>=h.closes then
   raise exception 'Тапсырма қолжетімсіз';
 end if;
 if h.rule like 'Ойын бағыты · %' and (not p_submit or not exists(select from komektap.work where homework_id=p_id and student=actor and answers=p_answers) or exists(select from jsonb_array_elements(h.questions) q where not (p_answers ? (q->>'id')))) then raise exception 'Ойынды аяқтаңыз'; end if;
 if p_revision=0 then
  insert into komektap.work values(p_id,actor,p_answers,1,case when p_submit then clock_timestamp() end)
  on conflict do nothing returning revision into next_revision;
 else
  update komektap.work set answers=p_answers,revision=revision+1,
    submitted=case when p_submit then clock_timestamp() end
  where homework_id=p_id and student=actor and submitted is null and revision=p_revision
  returning revision into next_revision;
 end if;
 if next_revision is null then raise exception 'Жұмыс күйін қайта жүктеңіз'; end if;
 return next_revision;
end $function$
;
CREATE OR REPLACE FUNCTION public.komektap_roster(p_class uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('guardian_name',(select p.full_name from auth.users u join komektap.profiles p on p.user_id=u.id where lower(u.email)=r.guardian_email and p.role='guardian'),'guardian_approved',
      exists(select from komektap.guardians g where g.class_id=r.class_id
        and g.student=r.student and g.guardian=r.guardian_request)) order by r.learner_name),'[]')
  from komektap.roster r join komektap.classes c on c.id=r.class_id
  where c.teacher=auth.uid() and c.id=p_class
$function$
;
create function komektap.purge(c uuid) returns void language plpgsql set search_path='' as $$
declare ids uuid[]; begin
select array_agg(id) into ids from komektap.homework where class_id=c;
delete from komektap.confirmations where homework_id=any(ids);
delete from komektap.ai_grading_jobs where homework_id=any(ids);
delete from komektap.game_attempts where homework_id=any(ids);
delete from komektap.results where homework_id=any(ids);
delete from komektap.work where homework_id=any(ids);
delete from komektap.parent_mail where class_id=c;
delete from komektap.guardians where class_id=c;
delete from komektap.roster where class_id=c;
delete from komektap.students where class_id=c;
delete from komektap.homework where class_id=c;
delete from komektap.classes where id=c;
end $$;
revoke all on function komektap.purge(uuid) from public,anon,authenticated;
create function public.komektap_remove_class(c uuid, confirmation text default null) returns text language plpgsql security definer set search_path='' as $$
declare label text; begin
select name||' · '||grade||'-сынып' into strict label from komektap.classes where id=c and teacher=auth.uid() and archived_at is null for update;
label:=label||' · '||(select count(*) from komektap.homework where class_id=c)||' тапсырма · '||(select count(*) from komektap.results r join komektap.homework h on h.id=r.homework_id where class_id=c)||' баға';
if confirmation is not null then
if confirmation<>label then raise exception 'Деректер өзгерді'; end if;
perform komektap.purge(c); end if;return label;end $$;

create table komektap.family(s uuid references auth.users on delete cascade,g uuid references auth.users on delete cascade,initiator uuid not null,ok boolean not null default false,primary key(s,g));
create unique index family_one on komektap.family(s) where ok;
create table komektap.dm(id uuid primary key default gen_random_uuid(),c uuid references komektap.classes on delete cascade,a uuid references auth.users on delete cascade,b uuid references auth.users on delete cascade,body text not null,ts timestamptz default now(),reported boolean default false);
create table komektap.blocked(a uuid references auth.users on delete cascade,b uuid references auth.users on delete cascade,primary key(a,b));
alter table komektap.dm enable row level security; revoke all on komektap.dm from public,anon,authenticated;
alter table komektap.family enable row level security; revoke all on komektap.family from public,anon,authenticated;
alter table komektap.blocked enable row level security; revoke all on komektap.blocked from public,anon,authenticated;
create function komektap.link_family(kid uuid,par uuid,grp uuid) returns void language plpgsql set search_path='' as $$
begin
if exists(select from komektap.guardians where student=kid and class_id=grp and guardian<>par) then raise exception 'Бұрынғы байланысты алдымен ажыратыңыз';end if;
insert into komektap.guardians(class_id,student,guardian) values(grp,kid,par) on conflict do nothing;
update komektap.roster set guardian_request=par,guardian_email=(select lower(email) from auth.users where id=par) where student=kid and class_id=grp;
end $$;
revoke all on function komektap.link_family(uuid,uuid,uuid) from public,anon,authenticated;
create function komektap.on_enroll() returns trigger language plpgsql security definer set search_path='' as $$
begin perform komektap.link_family(new.student,g,new.class_id) from komektap.family where s=new.student and ok; return new;end $$;
create trigger family_enroll after insert on komektap.students for each row execute function komektap.on_enroll();
create function public.komektap_family(op text default 'list',mail text default null,peer uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); kind text; other text; kid uuid; par uuid; accepted boolean; begin
select p.role into strict kind from komektap.profiles p join auth.users u on u.id=p.user_id where u.id=me and u.email_confirmed_at is not null and p.role in ('student','guardian');
other:=case when kind='student' then 'guardian' else 'student' end;
if op='find' then return (select jsonb_build_object('id',p.user_id,'name',p.full_name) from komektap.profiles p join auth.users u on u.id=p.user_id where lower(u.email)=lower(trim(mail)) and p.role=other and u.email_confirmed_at is not null);end if;
kid:=case when kind='student' then me else peer end; par:=case when kind='student' then peer else me end;
if op='select' then
if not exists(select from komektap.profiles p join auth.users u on u.id=p.user_id where u.id=peer and u.email_confirmed_at is not null and p.role=other) then raise exception 'Аккаунт табылмады';end if;
insert into komektap.family as f(s,g,initiator) values(kid,par,me) on conflict(s,g) do update set ok=f.ok or f.initiator<>me returning ok into accepted;
if accepted then perform komektap.link_family(kid,par,class_id) from komektap.students where student=kid and class_id in(select id from komektap.classes where archived_at is null);end if;
elsif op='remove' then
delete from komektap.family where s=kid and g=par;
delete from komektap.guardians where student=kid and guardian=par;
delete from komektap.parent_mail where student=kid and guardian=par and accepted_at is null;
update komektap.roster set guardian_request=null,guardian_email='' where student=kid and guardian_request=par;
end if;
return coalesce((select jsonb_agg(jsonb_build_object('id',p.user_id,'name',p.full_name,'ok',f.ok,'mine',initiator=me)) from komektap.family f join komektap.profiles p on p.user_id=case when s=me then g else s end where me in (s,g)),'[]');
end $$;
create function public.komektap_chat(grp uuid default null,peer uuid default null,op text default 'read',msg text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); contacts jsonb; begin
with pairs as (
select c.id,c.teacher a,s.student b from komektap.classes c join komektap.students s on s.class_id=c.id
union select c.id,c.teacher,g.guardian from komektap.classes c join komektap.guardians g on g.class_id=c.id
union select class_id,student,guardian from komektap.guardians)
select coalesce(jsonb_agg(distinct jsonb_build_object('c',c.id,'label',c.name||' · '||c.grade,'id',p.user_id,'name',p.full_name,'role',p.role)),'[]') into contacts
from pairs x join komektap.classes c on c.id=x.id and c.archived_at is null join komektap.profiles p on p.user_id=case when x.a=me then x.b else x.a end where me in (x.a,x.b);
if peer is null then return contacts;end if;
if not contacts @> jsonb_build_array(jsonb_build_object('c',grp,'id',peer)) then raise exception 'Хат алмасуға рұқсат жоқ';end if;
if op='block' then insert into komektap.blocked values(me,peer) on conflict do nothing;
elsif op='unblock' then delete from komektap.blocked where a=me and b=peer;
elsif op='report' then update komektap.dm set reported=true where id=msg::uuid and b=me and a=peer and c=grp;
elsif op='send' then
if length(trim(coalesce(msg,''))) not between 1 and 2000 or exists(select from komektap.blocked where (a=me and b=peer) or (b=me and a=peer)) then raise exception 'Хатты жіберу мүмкін емес';end if;
insert into komektap.dm(c,a,b,body) values(grp,me,peer,trim(msg));end if;
return jsonb_build_object('blocked',exists(select from komektap.blocked where a=me and b=peer),'messages',(select coalesce(jsonb_agg(to_jsonb(z) order by ts),'[]') from (select id,body,ts,a=me mine,reported and b=me reported from komektap.dm where c=grp and ((a=me and b=peer) or (b=me and a=peer)) order by ts desc limit 100)z));
end $$;
revoke all on function public.komektap_family(text,text,uuid) from public,anon; grant execute on function public.komektap_family(text,text,uuid) to authenticated;
revoke all on function public.komektap_chat(uuid,uuid,text,text) from public,anon; grant execute on function public.komektap_chat(uuid,uuid,text,text) to authenticated;
revoke all on function public.komektap_remove_class(uuid,text) from public,anon; grant execute on function public.komektap_remove_class(uuid,text) to authenticated;
