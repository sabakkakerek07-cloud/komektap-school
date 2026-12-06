CREATE OR REPLACE FUNCTION public.komektap_results()
 RETURNS TABLE(homework_id uuid, student uuid, topic text, score numeric, feedback jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select h.id,r.student,h.topic,r.score,r.feedback from komektap.results r join komektap.homework h on h.id=r.homework_id join komektap.classes c on c.id=h.class_id where h.archived_at is null and c.archived_at is null and (now()>=h.closes or h.closes='infinity'::timestamptz) and (r.student=auth.uid() or c.teacher=auth.uid() or exists(select from komektap.guardians g where g.class_id=c.id and g.student=r.student and g.guardian=auth.uid()))
$function$
;
create function public.komektap_edit_source(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
select jsonb_build_object('class',h.class_id,'format',h.format,'rule',h.rule,'questions',h.questions,'key',h.marking_key)
from komektap.homework h join komektap.classes c on c.id=h.class_id
where h.id=p_id and c.teacher=auth.uid() and c.archived_at is null and h.archived_at is null
$$;
revoke all on function public.komektap_edit_source(uuid) from public,anon;
grant execute on function public.komektap_edit_source(uuid) to authenticated;
