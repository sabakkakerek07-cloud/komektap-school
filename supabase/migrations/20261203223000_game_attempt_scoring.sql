create table if not exists komektap.game_attempts (
  homework_id uuid not null references komektap.homework(id) on delete cascade,
  student uuid not null references auth.users(id) on delete cascade,
  revision integer not null,
  question text not null,
  response text not null,
  correct boolean not null,
  primary key (homework_id, student, revision)
);
alter table komektap.game_attempts enable row level security;
revoke all on komektap.game_attempts from public, anon, authenticated;

create or replace function public.komektap_game_attempt(p_id uuid, p_question text, p_move text, p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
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
  revision:=public.komektap_save(p_id,p_revision,before_answers,false);
  insert into komektap.game_attempts values(p_id,actor,revision,p_question,p_move,matched);
  return jsonb_build_object('correct',matched,'revision',revision);
end $$;
revoke all on function public.komektap_game_attempt(uuid,text,text,integer) from public, anon;
grant execute on function public.komektap_game_attempt(uuid,text,text,integer) to authenticated;

create or replace function komektap.score_game_result()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  h komektap.homework;
  w komektap.work;
  groups text[];
  wrong_review jsonb;
begin
  if not exists(select 1 from komektap.game_attempts a where a.homework_id=new.homework_id and a.student=new.student) then return new; end if;
  select * into h from komektap.homework where id=new.homework_id;
  select * into w from komektap.work where homework_id=new.homework_id and student=new.student;
  if split_part(h.rule,E'\n',2) like 'Ойын топтары · %' then
    groups:=string_to_array(split_part(split_part(h.rule,E'\n',2),' · ',2),',');
  end if;
  with attempts as (
    select question,count(*) filter (where not correct) as wrong
    from komektap.game_attempts where homework_id=new.homework_id and student=new.student group by question
  ), stage_scores as (
    select count(*) filter (where w.answers->>(q->>'id')=h.marking_key->(q->>'id')->>'answer')::numeric
        / (count(*) + coalesce(sum(a.wrong),0)) as ratio
    from jsonb_array_elements(h.questions) with ordinality as t(q,i)
    left join attempts a on a.question=q->>'id'
    group by coalesce(nullif(groups[i::integer],''),i::text)
  )
  select round(10*avg(ratio),1) into new.score from stage_scores;
  select jsonb_agg(jsonb_build_object(
      'question',split_part(q->>'prompt',E'\n◇ ',1),
      'response',a.response,'answer',h.marking_key->a.question->>'answer',
      'explanation',coalesce(h.marking_key->a.question->>'explanation',''),'correct',false)
    order by a.revision)
    into wrong_review
  from komektap.game_attempts a
  cross join lateral jsonb_array_elements(h.questions) q
  where a.homework_id=new.homework_id and a.student=new.student and not a.correct and q->>'id'=a.question;
  new.feedback:=coalesce(wrong_review,'[]'::jsonb)||coalesce(new.feedback,'[]'::jsonb);
  return new;
end $$;
revoke all on function komektap.score_game_result() from public, anon, authenticated;
create trigger komektap_score_game_result before insert on komektap.results
for each row execute function komektap.score_game_result();