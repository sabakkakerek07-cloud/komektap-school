
create or replace function public.komektap_add_registered(p_class uuid,p_email text,p_parent text)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid; fullname text;
begin
 select u.id,p.full_name into uid,fullname from public.komektap_find_student(p_class,p_email) f join auth.users u on u.email=f.email join komektap.profiles p on p.user_id=u.id;
 if uid is null then raise exception 'Оқушы табылмады. Алдымен тіркелген поштаны таңдаңыз.'; end if;
 if exists(select from komektap.students where class_id=p_class and student=uid) then raise exception 'Оқушы осы сыныпқа қосылған.'; end if;
 if not exists(select from komektap.roster where class_id=p_class and learner_email=lower(trim(p_email))) then
 perform public.komektap_add_learner(p_class,fullname,trim(p_email),trim(p_parent));
 end if;
 update komektap.roster set student=uid,learner_name=fullname where class_id=p_class and learner_email=lower(trim(p_email)) and guardian_email=lower(trim(p_parent)) and (student is null or student=uid);
 if not found then raise exception 'Тізімдегі ата-ана поштасы басқа. Сынып тізімін тексеріңіз.'; end if;
 insert into komektap.students values(p_class,uid) on conflict do nothing;
 update komektap.roster r set guardian_request=u.id from auth.users u join komektap.profiles p on p.user_id=u.id and p.role='guardian'
 where r.class_id=p_class and r.student=uid and r.guardian_request is null and lower(u.email)=r.guardian_email and u.email_confirmed_at is not null and lower(trim(p.details))=lower(fullname);
end $$;
create or replace function public.komektap_teacher_directory(p_school text)
returns table(id uuid,name text) language sql stable security definer set search_path='' as $$
 select p.user_id,p.full_name from komektap.profiles p join komektap.teachers t on t.user_id=p.user_id
 where auth.uid() is not null and exists(select from auth.users where id=auth.uid() and email_confirmed_at is not null)
 and length(trim(p_school))>=2 and lower(trim(p.school))=lower(trim(p_school)) order by p.full_name limit 100;
$$;
create or replace function public.komektap_reschedule(p_id uuid,p_topic text,p_opens timestamptz,p_closes timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h komektap.homework; new_id uuid;
begin
 select a.* into h from komektap.homework a join komektap.classes c on c.id=a.class_id
 where a.id=p_id and c.teacher=auth.uid() and c.archived_at is null and a.archived_at is null for update of a;
 if h.id is null then raise exception 'Тапсырма табылмады немесе рұқсатыңыз жоқ.'; end if;
 if p_closes is null or p_opens is null or p_closes<=p_opens or p_closes<=now() or length(trim(coalesce(p_topic,''))) not between 2 and 240 then raise exception 'Тақырып пен уақытты тексеріңіз. Аяқталуы болашақта болуы керек.'; end if;
 if h.closes<=now() then
   if p_opens<now() then raise exception 'Қайта берілетін жұмыстың басталу уақытын болашаққа қойыңыз.'; end if;
   insert into komektap.homework(class_id,topic,rule,opens,closes,questions,marking_key,format,ai_feedback)
   values(h.class_id,trim(p_topic),h.rule,p_opens,p_closes,h.questions,h.marking_key,h.format,h.ai_feedback) returning id into new_id;
   return jsonb_build_object('id',new_id,'copied',true);
 end if;
 if h.opens<=now() and (p_opens<>h.opens or p_closes<h.closes) then raise exception 'Орындалып жатқан жұмыстың тек аяқталуын ұзартуға болады.'; end if;
 update komektap.homework set topic=trim(p_topic),opens=p_opens,closes=p_closes where id=p_id;
 return jsonb_build_object('id',p_id,'copied',false);
end $$;
revoke all on function public.komektap_add_registered(uuid,text,text),public.komektap_teacher_directory(text),public.komektap_reschedule(uuid,text,timestamptz,timestamptz) from public,anon;
grant execute on function public.komektap_add_registered(uuid,text,text),public.komektap_teacher_directory(text),public.komektap_reschedule(uuid,text,timestamptz,timestamptz) to authenticated;
