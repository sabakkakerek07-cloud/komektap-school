
create or replace function public.komektap_assign_now(
 p_class uuid,p_topic text,p_rule text,p_minutes integer,p_format text,p_questions jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare starts timestamptz:=clock_timestamp();
begin
 if p_minutes is null or p_minutes not between 1 and 240 then raise exception 'Ұзақтығын 1–240 минут аралығында таңдаңыз.'; end if;
 if not exists(select from komektap.classes where id=p_class and teacher=auth.uid() and archived_at is null) then raise exception 'Сынып қолжетімсіз.'; end if;
 return public.komektap_assign_generated(p_class,p_topic,p_rule,starts,starts+make_interval(mins=>p_minutes),p_format,p_questions);
end $$;
revoke all on function public.komektap_assign_now(uuid,text,text,integer,text,jsonb) from public,anon;
grant execute on function public.komektap_assign_now(uuid,text,text,integer,text,jsonb) to authenticated;
