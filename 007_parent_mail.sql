begin;
create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
create table komektap.parent_mail (
  event_key text primary key,
  guardian uuid not null references auth.users,
  student uuid not null references auth.users,
  class_id uuid not null references komektap.classes,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  attempts int not null default 0,
  retry_at timestamptz not null default now(),
  last_status int
);

alter table komektap.parent_mail enable row level security;

create function komektap.dispatch_parent_mail() returns void
language plpgsql security definer set search_path='' as $$
declare token text; sender text; mail record; status int;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('komektap-parent-mail',0)) then return; end if;
  perform komektap.grade_closed();

  select decrypted_secret into token from vault.decrypted_secrets where name='komektap_resend_key';
  select decrypted_secret into sender from vault.decrypted_secrets where name='komektap_resend_from';
  if nullif(token,'') is null or nullif(sender,'') is null then return; end if;

  insert into komektap.parent_mail(event_key,guardian,student,class_id,subject,body)
  select 'result/'||h.id||'/'||g.student||'/'||g.guardian,g.guardian,g.student,g.class_id,
      'Komektap: жаңа нәтиже', format(E'«%s» тапсырмасы: %s / 10.\nТүсіндірме мен қатемен жұмыс: https://sabakkakerek07-cloud.github.io/komektap-school/student.html',h.topic,r.score)
  from komektap.results r join komektap.homework h on h.id=r.homework_id
  join komektap.guardians g on g.class_id=h.class_id and g.student=r.student
  where h.closes<=now() and h.closes>now()-interval '7 days'
  on conflict do nothing;

  insert into komektap.parent_mail(event_key,guardian,student,class_id,subject,body)
  select 'week/'||date_trunc('week',now() at time zone 'Asia/Qyzylorda')::date||'/'||
      g.class_id||'/'||g.student||'/'||g.guardian,g.guardian,g.student,g.class_id,
      'Komektap: апталық үлгерім',
      format(E'Өткен аптадағы бағаланған жұмыс саны: %s. Орташа ұпай: %s / 10.\n%s\nТолық есеп: https://sabakkakerek07-cloud.github.io/komektap-school/student.html',
        count(*),round(avg(r.score),1),string_agg(h.topic||' — '||r.score||' / 10',E'\n' order by h.closes))
  from komektap.results r join komektap.homework h on h.id=r.homework_id
  join komektap.guardians g on g.class_id=h.class_id and g.student=r.student
  where extract(isodow from now() at time zone 'Asia/Qyzylorda')=1
    and h.closes >= ((date_trunc('week',now() at time zone 'Asia/Qyzylorda')-interval '7 days') at time zone 'Asia/Qyzylorda')
    and h.closes < (date_trunc('week',now() at time zone 'Asia/Qyzylorda') at time zone 'Asia/Qyzylorda')
  group by g.class_id,g.student,g.guardian on conflict do nothing;

  perform set_config('http.curlopt_timeout_msec','5000',true);
  for mail in select m.*,u.email from komektap.parent_mail m
    join komektap.guardians g on (g.class_id,g.student,g.guardian)=(m.class_id,m.student,m.guardian)
    join komektap.roster rr on rr.class_id=g.class_id and rr.student=g.student and rr.guardian_request=g.guardian
    join auth.users u on u.id=m.guardian and lower(u.email)=rr.guardian_email
    where m.accepted_at is null and u.email_confirmed_at is not null
       and m.retry_at<=now() and m.attempts<6 and m.created_at>now()-interval '23 hours'
    order by m.created_at limit 8
  loop
    begin
      select response.status into status from extensions.http((
        'POST','https://api.resend.com/emails',
        array[extensions.http_header('Authorization','Bearer '||token),
          extensions.http_header('Idempotency-Key',mail.event_key)],
        'application/json',
        jsonb_build_object('from',sender,'to',jsonb_build_array(mail.email),
          'subject',mail.subject,'text',mail.body)::text
      )::extensions.http_request) response;
    exception when others then status:=0;
    end;
    update komektap.parent_mail set attempts=attempts+1,last_status=status,
      accepted_at=case when status between 200 and 299 then clock_timestamp() end,
      retry_at=now()+interval '3 minutes' * power(2,attempts)
    where event_key=mail.event_key;
    perform pg_sleep(0.6);
  end loop;
end $$;
revoke all on function komektap.dispatch_parent_mail() from public,anon,authenticated;
select cron.schedule('komektap-parent-mail','*/5 * * * *','select komektap.dispatch_parent_mail()');
commit;

