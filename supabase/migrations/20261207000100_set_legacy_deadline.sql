CREATE OR REPLACE FUNCTION public.komektap_reschedule(p_id uuid, p_topic text, p_opens timestamp with time zone, p_closes timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h komektap.homework; new_id uuid;
begin
 select a.* into h from komektap.homework a join komektap.classes c on c.id=a.class_id
 where a.id=p_id and c.teacher=auth.uid() and c.archived_at is null and a.archived_at is null for update of a;
 if h.id is null then raise exception 'Тапсырма табылмады немесе рұқсатыңыз жоқ.'; end if;
 if p_closes is null or not isfinite(p_closes) or p_opens is null or p_closes<=p_opens or p_closes<=now() or length(trim(coalesce(p_topic,''))) not between 2 and 240 then raise exception 'Тақырып пен уақытты тексеріңіз. Аяқталуы болашақта болуы керек.'; end if;
 if h.closes<=now() then
   if p_opens<now() then raise exception 'Қайта берілетін жұмыстың басталу уақытын болашаққа қойыңыз.'; end if;
   insert into komektap.homework(class_id,topic,rule,opens,closes,questions,marking_key,format,ai_feedback)
   values(h.class_id,trim(p_topic),h.rule,p_opens,p_closes,h.questions,h.marking_key,h.format,h.ai_feedback) returning id into new_id;
   return jsonb_build_object('id',new_id,'copied',true);
 end if;
 if h.opens<=now() and (p_opens<>h.opens or (isfinite(h.closes) and p_closes<h.closes)) then raise exception 'Орындалып жатқан жұмыстың тек аяқталуын ұзартуға болады.'; end if;
 update komektap.homework set topic=trim(p_topic),opens=p_opens,closes=p_closes where id=p_id;
 return jsonb_build_object('id',p_id,'copied',false);
end $function$
;
