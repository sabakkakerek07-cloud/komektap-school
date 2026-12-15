-- Fix: graded homework with no deadline (closes = infinity) never appeared
-- in student/parent/teacher "Нәтижелер" (results) view, even though the
-- calendar correctly marked it as "Бағаланды" (graded).
--
-- Root cause: komektap_results() required now() >= h.closes to show a row.
-- now() is never >= 'infinity', so untimed assignments were silently
-- excluded from results forever, regardless of grading.
--
-- Fix: treat untimed assignments (closes = infinity) as always eligible
-- for results once a result row exists, matching the logic already used
-- in komektap_calendar().

CREATE OR REPLACE FUNCTION public.komektap_results()
RETURNS TABLE(homework_id uuid, student uuid, topic text, score numeric, feedback jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select h.id, r.student, h.topic, r.score, r.feedback
  from komektap.results r
  join komektap.homework h on h.id = r.homework_id
  join komektap.classes c on c.id = h.class_id
  where h.archived_at is null
    and c.archived_at is null
    and (h.closes = 'infinity'::timestamptz or now() >= h.closes)
    and (r.student = auth.uid() or c.teacher = auth.uid()
         or exists(select from komektap.guardians g where g.class_id = c.id and g.student = r.student and g.guardian = auth.uid()))
$function$;
