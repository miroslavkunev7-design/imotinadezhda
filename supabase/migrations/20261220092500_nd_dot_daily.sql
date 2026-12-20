-- An imported daily assignment belongs to one CRM account. Recurrence, the
-- original instructions and connector readiness are never supplied by a client.
create table public.nd_dot_daily (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_key text not null check(length(source_key) between 8 and 128),
  title text not null check(length(btrim(title)) between 1 and 200),
  prompt text not null check(length(btrim(prompt)) between 1 and 40000),
  original_schedule text not null, timing text not null,
  starts_on date not null, ends_on date, at_time time not null,
  enabled boolean not null default false,
  mode text not null check(mode in ('conversation','external')),
  delivery_text text, details text not null default '',
  ready boolean generated always as (mode='conversation' and coalesce(length(btrim(delivery_text))>0,false)) stored,
  latest_at timestamptz, latest_date date, latest_text text,
  unique(owner_id,source_key), unique(owner_id,id),
  check (ends_on is null or ends_on>=starts_on), check (not enabled or ready)
);
create index nd_dot_daily_due on public.nd_dot_daily(at_time) where enabled;
alter table public.nd_dot_daily enable row level security;
revoke all on public.nd_dot_daily from public,anon,authenticated;
grant select (id,owner_id,title,prompt,at_time,starts_on,ends_on,enabled,ready,details,latest_at,latest_text,latest_date)
  on public.nd_dot_daily to authenticated;
grant update(enabled) on public.nd_dot_daily to authenticated;
create policy nd_daily_read on public.nd_dot_daily for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.nd_is_staff()));
create policy nd_daily_switch on public.nd_dot_daily for update to authenticated
  using (owner_id=(select auth.uid()) and (select public.nd_is_staff()) and ready)
  with check (owner_id=(select auth.uid()) and (select public.nd_is_staff()) and ready
    and (not enabled or ends_on is null or ends_on >= (now() at time zone 'Europe/Sofia')::date));

-- Notifications are independent of delivery in the private inbox. A lost
-- network response must not reissue the message or the notification.
create table nd_dot_internal.daily_notices(
  ticket uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  daily_id uuid, day date not null, dry boolean not null default false,
  expires timestamptz not null default now()+interval '6 minutes',
  claimed boolean not null default false, status text, delivered integer,
  foreign key(owner_id,daily_id) references public.nd_dot_daily(owner_id,id) on delete cascade,
  check (dry or daily_id is not null), unique(daily_id,day)
);
revoke all on nd_dot_internal.daily_notices from public,anon,authenticated;

create function public.nd_dot_notice_claim(p_ticket uuid) returns jsonb
language sql security definer set search_path='' as $f$
  update nd_dot_internal.daily_notices n set claimed=true
   where n.ticket=p_ticket and not n.claimed and n.expires>now()
   and exists (select from public.nd_staff s where s.user_id=n.owner_id)
   and (n.dry or exists(select from public.nd_dot_daily t where t.id=n.daily_id
     and t.owner_id=n.owner_id and t.enabled and t.ready and t.latest_date=n.day))
  returning jsonb_build_object('owner',n.owner_id,'id',coalesce(n.daily_id,n.ticket),'day',n.day,'dry',n.dry);
$f$;
create function public.nd_dot_notice_finish(p_ticket uuid,p_status text,p_count integer) returns boolean
language plpgsql security definer set search_path='' as $f$
begin
  update nd_dot_internal.daily_notices n set status=p_status,delivered=p_count
   where n.ticket=p_ticket and n.claimed and n.expires>now() and n.status is null and p_count>=0
     and p_status in ('sent','dry','unconfigured','unavailable','failed')
     and (not n.dry or (p_count=0 and p_status in ('dry','unconfigured','failed')));
  return found;
end $f$;
create function nd_dot_internal.deliver_notice(p_ticket uuid) returns bigint
language sql security invoker set search_path='' as $f$
  select net.http_post(
      url:='https://imotinadezhda.bg/api/voice?fn=dot-notice',
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||p_ticket::text),
      body:='{}'::jsonb,timeout_milliseconds:=45000)
$f$;

-- Recompute local date each minute, including across timezone changes. Each
-- invitation is the broker's approved text. Never send the task to a model.
create function nd_dot_internal.daily_tick() returns integer
language plpgsql security invoker set search_path='' as $f$
declare
  bg timestamp:=now() at time zone 'Europe/Sofia'; d date:=bg::date;
  work public.nd_dot_daily%rowtype; invite uuid; n integer:=0;
begin
  delete from nd_dot_internal.daily_notices where expires<now()-interval '30 days';
  for work in select t.* from public.nd_dot_daily t where t.enabled and t.ready
       and t.starts_on<=d and (t.ends_on is null or t.ends_on>=d) and t.at_time<=bg::time
       and (t.latest_date is null or t.latest_date<d)
       and exists(select from public.nd_staff s where s.user_id=t.owner_id)
       order by t.at_time,t.id limit 100 for update skip locked
  loop
    update public.nd_dot_daily set latest_date=d,latest_at=now(),latest_text=work.delivery_text where id=work.id;
    insert into public.nd_dot_runs(owner_id,schedule_id,run_date,title,result)
     values(work.owner_id,work.id,d,work.title,work.delivery_text)
     on conflict(owner_id,schedule_id,run_date) do nothing;
    if not found then continue; end if;
    n:=n+1;
    insert into nd_dot_internal.daily_notices(owner_id,daily_id,day)
     values(work.owner_id,work.id,d) on conflict(daily_id,day) do nothing returning ticket into invite;
    if invite is not null then
      begin
        perform nd_dot_internal.deliver_notice(invite);
      exception when others then
        update nd_dot_internal.daily_notices set status='failed' where ticket=invite;
      end;
    end if;
  end loop;
  return n;
end $f$;

revoke all on function nd_dot_internal.daily_tick(),nd_dot_internal.deliver_notice(uuid),
  public.nd_dot_notice_claim(uuid),public.nd_dot_notice_finish(uuid,text,integer)
  from public,anon,authenticated;
grant execute on function public.nd_dot_notice_claim(uuid),public.nd_dot_notice_finish(uuid,text,integer) to service_role;
select cron.schedule('nd-personal-daily','* * * * *','select nd_dot_internal.daily_tick()');
notify pgrst,'reload schema';
