alter table komektap.classes alter column teacher drop not null;
alter table komektap.confirmations alter column teacher drop not null;

create function public.komektap_find_guardian(p_class uuid, p_email text)
returns table(email text, full_name text)
language sql stable security definer set search_path = ''
as $$
  select u.email::text, p.full_name
  from auth.users u
  join komektap.profiles p on p.user_id = u.id and p.role = 'guardian'
  where u.email_confirmed_at is not null
    and lower(u.email) = lower(trim(p_email))
    and exists (
      select 1 from komektap.classes c
      where c.id = p_class and c.teacher = auth.uid() and c.archived_at is null
    );
$$;

create function public.komektap_update_class(p_class uuid, p_name text, p_grade integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(length(trim(p_name)),0) not between 2 and 240 or p_grade is null or p_grade not between 5 and 11 then
    raise exception 'Сынып атауы мен деңгейін тексеріңіз.';
  end if;
  update komektap.classes set name = trim(p_name), grade = p_grade
  where id = p_class and teacher = auth.uid() and archived_at is null;
  if not found then raise exception 'Сынып табылмады немесе рұқсат жоқ.'; end if;
end;
$$;

create function public.komektap_change_roster(p_roster uuid, p_action text, p_parent text default null)
returns void language plpgsql security definer set search_path = ''
as $$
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
    if entry.guardian_email = parent_email and entry.guardian_request = parent_id then return; end if;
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
  end if;
end;
$$;

create function public.komektap_delete_my_account(p_confirmation text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_email text;
begin
  if uid is null or p_confirmation is distinct from 'ӨШІРУ' then
    raise exception 'Аккаунтты өшіру үшін растау қажет.';
  end if;
  select lower(email) into old_email from auth.users where id = uid for update;
  if not found then raise exception 'Аккаунт табылмады.'; end if;

  delete from komektap.parent_mail
  where guardian = uid or student = uid or (
    accepted_at is null and class_id in (select id from komektap.classes where teacher = uid)
  );
  update komektap.classes set teacher = null, archived_at = coalesce(archived_at, clock_timestamp())
  where teacher = uid;
  delete from komektap.confirmations where student = uid;
  update komektap.confirmations set teacher = null where teacher = uid;
  delete from komektap.ai_grading_jobs where student = uid;
  delete from komektap.results where student = uid;
  delete from komektap.work where student = uid;
  delete from komektap.guardians where guardian = uid or student = uid;
  delete from komektap.students where student = uid;
  delete from komektap.roster where student = uid or learner_email = old_email;
  update komektap.roster set guardian_request = null, guardian_email = ''
  where guardian_request = uid or guardian_email = old_email;
  delete from komektap.teachers where user_id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.komektap_find_guardian(uuid,text),
  public.komektap_update_class(uuid,text,integer), public.komektap_change_roster(uuid,text,text),
  public.komektap_delete_my_account(text) from public, anon;
grant execute on function public.komektap_find_guardian(uuid,text),
  public.komektap_update_class(uuid,text,integer), public.komektap_change_roster(uuid,text,text),
  public.komektap_delete_my_account(text) to authenticated;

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
 update komektap.roster r set guardian_request=u.id from auth.users u join komektap.profiles p on p.user_id=u.id and p.role='guardian'
 where r.class_id=p_class and r.student=uid and r.guardian_request is null and lower(u.email)=r.guardian_email and u.email_confirmed_at is not null and lower(trim(p.details))=lower(fullname);
end $function$;
