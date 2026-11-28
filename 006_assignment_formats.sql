begin;
alter table komektap.homework add column format text not null default 'fill';
create function public.komektap_assign(p_class uuid,p_topic text,p_rule text,p_opens timestamptz,
  p_closes timestamptz,p_format text,p_questions jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare assignment uuid;
begin
  if p_format is null or p_format not in ('test','match','fill','example','survey') then
    raise exception 'Тапсырма түрін таңдаңыз';
  end if;
  assignment:=public.komektap_publish(p_class,p_topic,p_rule,p_opens,p_closes,p_questions);
  if p_format in ('test','match','survey') then
    if exists(select from jsonb_array_elements(p_questions) q
        where jsonb_typeof(q->'choices') is distinct from 'array') then
      raise exception 'Жауап нұсқаларын енгізіңіз';
    end if;
    if exists(select from jsonb_array_elements(p_questions) q
       where jsonb_array_length(q->'choices') not between 2 and 10
          or (select count(distinct val) from jsonb_array_elements_text(q->'choices') v(val))
             <> jsonb_array_length(q->'choices')
          or exists(select from jsonb_array_elements_text(q->'choices') v(val)
               where length(trim(val)) not between 1 and 300)
          or (p_format<>'survey' and not ((q->'choices') ? trim(q->>'answer')))) then
      raise exception 'Нұсқаларды және дұрыс жауапты тексеріңіз';
    end if;
  end if;
  update komektap.homework h set format=p_format,
    questions=(select jsonb_agg(prompt || case when p_format in ('test','match','survey')
      then jsonb_build_object('choices',p_questions->(n::int-1)->'choices') else '{}'::jsonb end order by n)
      from jsonb_array_elements(h.questions) with ordinality s(prompt,n))
  where h.id=assignment;
  return assignment;
end $$;

create or replace function komektap.grade_closed() returns void
language sql security definer set search_path='' as $$
  insert into komektap.results(homework_id,student,score,feedback)
  select h.id,w.student,round(10*count(*) filter(where item.correct)::numeric/count(*),1),
    jsonb_agg(jsonb_build_object('question',item.prompt,'response',item.response,
      'answer',case when h.format<>'survey' then item.answer end,
      'explanation',item.explanation,'correct',coalesce(item.correct,false)) order by item.ordinal)
  from komektap.submissions w join komektap.homework h on h.id=w.homework_id
  cross join lateral (
    select q->>'prompt' as prompt, w.answers->>(q->>'id') as response,
      h.marking_key->(q->>'id')->>'answer' as answer,
      h.marking_key->(q->>'id')->>'explanation' as explanation,
      case when h.format='survey' then (q->'choices') ? coalesce(w.answers->>(q->>'id'),'')
       else lower(trim(w.answers->>(q->>'id')))=lower(trim(h.marking_key->(q->>'id')->>'answer')) end as correct,
      ordinal
    from jsonb_array_elements(h.questions) with ordinality as question(q,ordinal)
  ) item
  where h.closes<=now() and (h.format<>'example')
    and not exists(select from komektap.results r where r.homework_id=h.id and r.student=w.student)
  group by h.id,w.student
  on conflict do nothing
$$;
revoke all on function public.komektap_assign(uuid,text,text,timestamptz,timestamptz,text,jsonb) from public,anon;
grant execute on function public.komektap_assign(uuid,text,text,timestamptz,timestamptz,text,jsonb) to authenticated;
commit;
