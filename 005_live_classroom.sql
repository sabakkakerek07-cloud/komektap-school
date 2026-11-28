begin;

create table komektap.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('teacher','student','guardian')),
  full_name text not null,
  age integer not null check (age between 5 and 120),
  phone text not null,
  region text not null,
  school text not null,
  details text not null,
  created_at timestamptz not null default now()
);

alter table komektap.profiles enable row level security;

alter table komektap.classes add column materials text not null default '';

create table komektap.roster (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references komektap.classes,
  learner_name text not null,
  learner_email text not null,
  guardian_email text not null,
  student uuid references auth.users,
  guardian_request uuid references auth.users,
  unique (class_id, learner_email)
);

alter table komektap.roster enable row level security;

create function public.komektap_profile() returns jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(p) || jsonb_build_object('approved',exists(
    select from komektap.teachers t where t.user_id=p.user_id))
  from komektap.profiles p where p.user_id=auth.uid()
$$;

create function public.komektap_register(
  p_role text,p_name text,p_age int,p_phone text,p_region text,p_school text,p_details text
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from auth.users where id=auth.uid() and email_confirmed_at is not null) then
    raise exception 'Электрондық поштаны растаңыз';
  end if;
  if not coalesce(p_role in ('teacher','student','guardian'),false)
     or length(trim(coalesce(p_name,''))) not between 2 and 120
     or coalesce(p_age,0) not between 5 and 120
     or coalesce(p_phone,'') !~ '^[+0-9 ()-]{7,24}$'
     or length(trim(coalesce(p_region,''))) not between 2 and 120
     or length(trim(coalesce(p_school,''))) not between 1 and 160
     or length(trim(coalesce(p_details,''))) not between 1 and 240 then
    raise exception 'Тіркелу өрістерін тексеріңіз';
  end if;
  insert into komektap.profiles(user_id,role,full_name,age,phone,region,school,details)
  values(auth.uid(),p_role,trim(p_name),p_age,trim(p_phone),trim(p_region),trim(p_school),trim(p_details))
  on conflict(user_id) do nothing;
  return public.komektap_profile();
end $$;

create function public.komektap_membership() returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); email text; kind text; child_name text;
begin
  select lower(u.email),p.role,p.details into email,kind,child_name
  from auth.users u join komektap.profiles p on p.user_id=u.id
  where u.id=who and u.email_confirmed_at is not null;
  if kind='student' then
    with linked as (
      update komektap.roster r set student=who
      where r.learner_email=email and r.student is null returning r.class_id
    )
    insert into komektap.students(class_id,student) select class_id,who from linked on conflict do nothing;
    return coalesce((select jsonb_agg(jsonb_build_object('class',c.name,'grade',c.grade))
      from komektap.students s join komektap.classes c on c.id=s.class_id where s.student=who),'[]');
  end if;
  if kind='guardian' then
    update komektap.roster r set guardian_request=who
    where r.guardian_email=email and lower(trim(r.learner_name))=lower(trim(child_name))
      and r.guardian_request is null;
    return coalesce((select jsonb_agg(jsonb_build_object('class',c.name,'child',r.learner_name,
      'approved',exists(select from komektap.guardians g
       where g.class_id=r.class_id and g.student=r.student and g.guardian=who)))
      from komektap.roster r join komektap.classes c on c.id=r.class_id
      where r.guardian_request=who),'[]');
  end if;
  return '[]'::jsonb;
end $$;

create function public.komektap_roster(p_class uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('guardian_approved',
      exists(select from komektap.guardians g where g.class_id=r.class_id
        and g.student=r.student and g.guardian=r.guardian_request)) order by r.learner_name),'[]')
  from komektap.roster r join komektap.classes c on c.id=r.class_id
  where c.teacher=auth.uid() and c.id=p_class
$$;

create function public.komektap_add_learner(p_class uuid,p_name text,p_email text,p_parent text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from komektap.classes where id=p_class and teacher=auth.uid()) then
    raise exception 'Сынып қолжетімсіз';
  end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 120
     or coalesce(p_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or coalesce(p_parent,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or length(p_email)>254 or length(p_parent)>254 or lower(p_email)=lower(p_parent) then
    raise exception 'Аты-жөні мен пошта мекенжайларын тексеріңіз';
  end if;
  insert into komektap.roster(class_id,learner_name,learner_email,guardian_email)
  values(p_class,trim(p_name),lower(p_email),lower(p_parent));
end $$;

create function public.komektap_approve_guardian(p_roster uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  insert into komektap.guardians(class_id,student,guardian)
  select r.class_id,r.student,r.guardian_request
  from komektap.roster r join komektap.classes c on c.id=r.class_id
  join auth.users u on u.id=r.guardian_request and lower(u.email)=r.guardian_email
  where r.id=p_roster and c.teacher=auth.uid() and r.student is not null
    and u.email_confirmed_at is not null
  on conflict do nothing;
end $$;

create function public.komektap_materials(p_class uuid,p_text text default null) returns text
language plpgsql security definer set search_path='' as $$
begin
  if p_text is not null then
    if length(p_text)>20000 then raise exception 'Мәтін тым ұзын'; end if;
    update komektap.classes set materials=p_text where id=p_class and teacher=auth.uid();
  end if;
  return (select materials from komektap.classes where id=p_class and teacher=auth.uid());
end $$;

create function public.komektap_teacher_homework(p_class uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('topic',h.topic,'opens',h.opens,'closes',h.closes)
    order by h.opens desc),'[]')
  from komektap.homework h join komektap.classes c on c.id=h.class_id
  where c.teacher=auth.uid() and c.id=p_class
$$;

create function komektap.grade_closed() returns void
language sql security definer set search_path='' as $$
  insert into komektap.results(homework_id,student,score,feedback)
  select h.id,w.student,round(10*count(*) filter(where item.correct)::numeric/count(*),1),
    jsonb_agg(jsonb_build_object('question',item.prompt,'response',item.response,
      'answer',item.answer,'explanation',item.explanation,'correct',item.correct) order by item.ordinal)
  from komektap.submissions w join komektap.homework h on h.id=w.homework_id
  cross join lateral (
    select q->>'prompt' as prompt, w.answers->>(q->>'id') as response,
      h.marking_key->(q->>'id')->>'answer' as answer,
      h.marking_key->(q->>'id')->>'explanation' as explanation,
      lower(trim(w.answers->>(q->>'id')))=lower(trim(h.marking_key->(q->>'id')->>'answer')) as correct,
      ordinal
    from jsonb_array_elements(h.questions) with ordinality as question(q,ordinal)
  ) item
  where h.closes<=now()
    and not exists(select from komektap.results r where r.homework_id=h.id and r.student=w.student)
  group by h.id,w.student
  on conflict do nothing
$$;

create function public.komektap_report() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform komektap.grade_closed();
  return coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object(
    'closes',h.closes,'student_name',p.full_name,'confirmed',c.confirmed_at is not null,
    'can_confirm',g.teacher=auth.uid()) order by h.closes desc)
  from public.komektap_results() r join komektap.homework h on h.id=r.homework_id
  join komektap.classes g on g.id=h.class_id
  left join komektap.profiles p on p.user_id=r.student
  left join komektap.confirmations c on c.homework_id=r.homework_id and c.student=r.student),'[]');
end $$;

revoke all on all tables in schema komektap from public,anon,authenticated;
revoke all on all functions in schema komektap from public,anon,authenticated;
revoke all on function public.komektap_profile(),public.komektap_register(text,text,int,text,text,text,text),
  public.komektap_membership(),public.komektap_roster(uuid),public.komektap_add_learner(uuid,text,text,text),
  public.komektap_approve_guardian(uuid),public.komektap_materials(uuid,text),
  public.komektap_teacher_homework(uuid),public.komektap_report() from public,anon;
grant execute on function public.komektap_profile(),public.komektap_register(text,text,int,text,text,text,text),
  public.komektap_membership(),public.komektap_roster(uuid),public.komektap_add_learner(uuid,text,text,text),
  public.komektap_approve_guardian(uuid),public.komektap_materials(uuid,text),
  public.komektap_teacher_homework(uuid),public.komektap_report() to authenticated;
commit;


