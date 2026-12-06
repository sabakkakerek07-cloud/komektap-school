drop trigger if exists family_enroll on komektap.students;
create function komektap.attach_roster_guardian(p_id uuid) returns void language plpgsql set search_path='' as $$
declare entry komektap.roster; parent_id uuid;
begin
 select r.* into entry from komektap.roster r join komektap.classes c on c.id=r.class_id
 join komektap.students s on s.class_id=r.class_id and s.student=r.student
 where r.id=p_id and c.archived_at is null for update of r;
 if not found then return; end if;
 select u.id into parent_id from auth.users u join komektap.profiles p on p.user_id=u.id
 where lower(u.email)=entry.guardian_email and u.email_confirmed_at is not null and p.role='guardian';
 if parent_id is null then return; end if;
 insert into komektap.guardians(class_id,student,guardian)
 values(entry.class_id,entry.student,parent_id) on conflict do nothing;
 update komektap.roster set guardian_request=parent_id where id=p_id;
end $$;
revoke all on function komektap.attach_roster_guardian(uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.komektap_results()
 RETURNS TABLE(homework_id uuid, student uuid, topic text, score numeric, feedback jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select h.id,r.student,h.topic,r.score,r.feedback from komektap.results r join komektap.homework h on h.id=r.homework_id join komektap.classes c on c.id=h.class_id where h.archived_at is null and c.archived_at is null and now()>=h.closes and (r.student=auth.uid() or c.teacher=auth.uid() or exists(select from komektap.guardians g where g.class_id=c.id and g.student=r.student and g.guardian=auth.uid()))
$function$
;
CREATE OR REPLACE FUNCTION public.komektap_add_registered(p_class uuid, p_email text, p_parent text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid; fullname text;
begin
 if not exists(select 1 from public.komektap_find_guardian(p_class,p_parent)) then
   raise exception 'Расталған ата-ана аккаунтын таңдаңыз.';
 end if;
 select u.id,p.full_name into uid,fullname from public.komektap_find_student(p_class,p_email) f join auth.users u on u.email=f.email join komektap.profiles p on p.user_id=u.id;
 if uid is null then raise exception 'Оқушы табылмады. Алдымен тіркелген поштаны таңдаңыз.'; end if;
 if exists(select from komektap.students where class_id=p_class and student=uid) then raise exception 'Оқушы осы сыныпқа қосылған.'; end if;
 if not exists(select from komektap.roster where class_id=p_class and learner_email=lower(trim(p_email))) then
 perform public.komektap_add_learner(p_class,fullname,trim(p_email),trim(p_parent));
 end if;
 update komektap.roster set student=uid,learner_name=fullname where class_id=p_class and learner_email=lower(trim(p_email)) and guardian_email=lower(trim(p_parent)) and (student is null or student=uid);
 if not found then raise exception 'Тізімдегі ата-ана поштасы басқа. Сынып тізімін тексеріңіз.'; end if;
 insert into komektap.students values(p_class,uid) on conflict do nothing;
 perform komektap.attach_roster_guardian(r.id) from komektap.roster r where r.class_id=p_class and r.student=uid;
end $function$
;
CREATE OR REPLACE FUNCTION public.komektap_change_roster(p_roster uuid, p_action text, p_parent text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  entry komektap.roster%rowtype;
  parent_id uuid;
  parent_email text;
begin
  if p_action is null or p_action not in ('set_guardian','clear_guardian','remove_student') then
    raise exception 'Әрекет қолжетімсіз.';
  end if;
  select r.* into entry
  from komektap.roster r join komektap.classes c on c.id = r.class_id
  where r.id = p_roster and c.teacher = auth.uid() and c.archived_at is null
  for update of r, c;
  if not found then raise exception 'Сынып жазбасы табылмады немесе рұқсат жоқ.'; end if;

  if p_action = 'set_guardian' then
    select u.id, lower(u.email) into parent_id, parent_email
    from public.komektap_find_guardian(entry.class_id, p_parent) f
    join auth.users u on u.email = f.email
    for key share of u;
    if parent_id is null then raise exception 'Расталған ата-ана аккаунтын таңдаңыз.'; end if;
    
  end if;

  delete from komektap.parent_mail
  where class_id = entry.class_id and student = entry.student and accepted_at is null;
  delete from komektap.guardians where class_id = entry.class_id and student = entry.student;
  if p_action = 'remove_student' then
    delete from komektap.students where class_id = entry.class_id and student = entry.student;
    delete from komektap.roster where id = entry.id;
  else
    update komektap.roster
    set guardian_email = coalesce(parent_email, ''), guardian_request = parent_id
    where id = entry.id;
    if p_action = 'set_guardian' then perform komektap.attach_roster_guardian(entry.id); end if;
  end if;
end;
$function$
;
create or replace function public.komektap_family(op text default 'list',mail text default null,peer uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from komektap.profiles p join auth.users u on u.id=p.user_id
   where p.user_id=auth.uid() and p.role='guardian' and u.email_confirmed_at is not null) then
   raise exception 'Бұл бөлім ата-анаға арналған.';
 end if;
 if op not in ('list','find') then raise exception 'Байланысты сынып мұғалімі басқарады.'; end if;
 return coalesce((select jsonb_agg(to_jsonb(child) order by child.name) from (
   select distinct p.user_id id,p.full_name name from komektap.guardians g
   join komektap.classes c on c.id=g.class_id and c.archived_at is null
   join komektap.profiles p on p.user_id=g.student
   join auth.users u on u.id=g.student
   where g.guardian=auth.uid() and (op='list' or lower(u.email)=lower(trim(mail)))
 ) child),'[]'::jsonb);
end $$;
select komektap.attach_roster_guardian(r.id) from komektap.roster r
join komektap.classes c on c.id=r.class_id and c.archived_at is null
where r.student is not null and r.guardian_email <> ''
and not exists(select from komektap.guardians g where g.class_id=r.class_id and g.student=r.student);

CREATE OR REPLACE FUNCTION public.komektap_membership()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare who uuid:=auth.uid(); email text; kind text; child_name text;
begin
  select lower(u.email),p.role,p.details into email,kind,child_name
  from auth.users u join komektap.profiles p on p.user_id=u.id
  where u.id=who and u.email_confirmed_at is not null;
  if kind='student' then
    with linked as (
      update komektap.roster r set student=who
      where r.learner_email=email and r.student is null
        and exists (select from komektap.classes c where c.id=r.class_id and c.archived_at is null)
      returning r.class_id
    )
    insert into komektap.students(class_id,student) select class_id,who from linked on conflict do nothing;
    return coalesce((select jsonb_agg(jsonb_build_object('class',c.name,'grade',c.grade))
      from komektap.students s join komektap.classes c on c.id=s.class_id
      where s.student=who and c.archived_at is null),'[]'::jsonb);
  end if;
  if kind='guardian' then
    return coalesce((select jsonb_agg(jsonb_build_object('class',c.name,'child',r.learner_name,
      'approved',exists(select from komektap.guardians g
       where g.class_id=r.class_id and g.student=r.student and g.guardian=who)))
      from komektap.roster r join komektap.classes c on c.id=r.class_id
      where r.guardian_request=who and c.archived_at is null and exists(select from komektap.guardians g where g.class_id=r.class_id and g.student=r.student and g.guardian=who)),'[]'::jsonb);
  end if;
  return '[]'::jsonb;
end $function$
;
