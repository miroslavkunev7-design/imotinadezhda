-- Fixed, reviewed task adapters. The prompt, schedule, rules, adapter and
-- confirmation digest cannot be configured via the public REST client.
drop policy nd_daily_switch on public.nd_dot_daily;
alter table public.nd_dot_daily drop column ready cascade;
alter table public.nd_dot_daily
 add column kind text check(kind in ('messenger','owners','campaign','audit','matches','shops','evening')),
 add column cadence text not null default 'daily' check(cadence in ('daily','twice','hourly')),
 add column second_time time, add column rules text not null default '',
 add column approved_hash text, add column last_slot timestamp, add column checked_at timestamptz,
 add column last_status text check(last_status in ('blocked','partial','done','running','failed','waiting')),
 add column run_state jsonb not null default '{}'::jsonb,
 add constraint daily_twice check ((cadence='twice')=(second_time is not null) and (second_time is null or second_time>at_time)),
 add constraint daily_approved check(kind is null or (length(rules)>0 and approved_hash is not null));
alter table public.nd_dot_daily add column ready boolean generated always as
 ((kind is null and mode='conversation' and coalesce(length(btrim(delivery_text))>0,false))
  or (kind is not null and mode='external' and approved_hash is not null)) stored;
alter table public.nd_dot_daily add constraint daily_live check(not enabled or ready);
grant select (kind,cadence,second_time,rules,last_status,checked_at,ready) on public.nd_dot_daily to authenticated;
create policy nd_daily_switch on public.nd_dot_daily for update to authenticated
 using (owner_id=(select auth.uid()) and (select public.nd_is_staff()) and ready)
 with check (owner_id=(select auth.uid()) and (select public.nd_is_staff()) and ready
    and (not enabled or ends_on is null or ends_on >= (now() at time zone 'Europe/Sofia')::date));
create unique index nd_dot_kind_once on public.nd_dot_daily(owner_id,kind) where kind is not null;

alter table nd_dot_internal.daily_notices drop constraint daily_notices_daily_id_day_key;
alter table nd_dot_internal.daily_notices add column slot time not null default '00:00',
 add constraint nd_notice_slot unique(daily_id,day,slot);

create table nd_dot_internal.agenda_jobs(
 item uuid primary key references public.nd_dot_daily(id) on delete cascade,
 ticket uuid not null unique default gen_random_uuid(), slot timestamp not null,
 dry boolean not null, expires timestamptz not null default now()+interval '4 minutes',
 claimed boolean not null default false, request_id bigint, rule_hash text
);
revoke all on nd_dot_internal.agenda_jobs from public,anon,authenticated;

create function nd_dot_internal.agenda_toggle() returns trigger
 language plpgsql security definer set search_path='' as $fn$
begin
 if new.enabled is distinct from old.enabled then
    delete from nd_dot_internal.agenda_jobs where item=new.id;
    if new.last_status='running' then new.last_status='waiting'; end if;
 end if;
 return new;
end $fn$;
create trigger nd_agenda_pause before update of enabled on public.nd_dot_daily
 for each row execute function nd_dot_internal.agenda_toggle();

create function nd_dot_internal.agenda_slot(c text, first_at time, second_at time, bg timestamp)
 returns timestamp language sql immutable set search_path='' as $fn$
 select case when c='hourly' then date_trunc('hour',bg)
   when c='twice' and bg::time>=second_at then bg::date+second_at
   when bg::time>=first_at then bg::date+first_at end
$fn$;

create function nd_dot_internal.queue_agenda(p_item uuid, p_slot timestamp, p_test boolean)
 returns bigint language plpgsql security invoker set search_path='' as $fn$
declare token uuid; req bigint;
begin
 insert into nd_dot_internal.agenda_jobs(item,slot,dry)
 select t.id,p_slot,p_test from public.nd_dot_daily t where t.id=p_item and t.enabled and t.ready and t.kind is not null
 on conflict(item) do nothing returning ticket into token;
 if token is null then return null; end if;
 if not p_test then
   update public.nd_dot_daily set last_slot=p_slot,last_status='running' where id=p_item;
 end if;
 select net.http_post(url:='https://imotinadezhda.bg/api/voice?fn=dot-agenda',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token::text),
  body:='{}'::jsonb,timeout_milliseconds:=110000) into req;
 update nd_dot_internal.agenda_jobs set request_id=req where item=p_item;
 return req;
end $fn$;

-- Legacy personal text reminders keep their original delivery path.
create or replace function nd_dot_internal.daily_tick() returns integer
language plpgsql security invoker set search_path='' as $f$
declare
  bg timestamp:=now() at time zone 'Europe/Sofia'; d date:=bg::date;
  work public.nd_dot_daily%rowtype; invite uuid; n integer:=0;
begin
  delete from nd_dot_internal.daily_notices where expires<now()-interval '30 days';
  for work in select t.* from public.nd_dot_daily t where t.kind is null and t.enabled and t.ready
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
     values(work.owner_id,work.id,d) on conflict(daily_id,day,slot) do nothing returning ticket into invite;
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


alter function nd_dot_internal.daily_tick() rename to text_tick;
create function nd_dot_internal.daily_tick() returns integer
 language plpgsql security invoker set search_path='' as $fn$
declare bg timestamp:=now() at time zone 'Europe/Sofia'; work record; n integer;
begin
 if not pg_try_advisory_xact_lock(1267445219) then return 0;end if;
 n:=nd_dot_internal.text_tick();
 with timed_out as (delete from nd_dot_internal.agenda_jobs where expires<=now() returning item,dry)
 update public.nd_dot_daily t set checked_at=now(),last_status='failed',
 details='Няма потвърден отговор. Провери връзката с Тед.' from timed_out x where t.id=x.item;
 for work in select t.id,s.due from public.nd_dot_daily t
  cross join lateral (select nd_dot_internal.agenda_slot(t.cadence,t.at_time,t.second_time,bg) due) s
  where t.kind is not null and t.enabled and t.ready and t.starts_on<=bg::date and (t.ends_on is null or t.ends_on>=bg::date)
   and s.due is not null and bg<s.due+interval '5 minutes' and (t.last_slot is null or t.last_slot<s.due)
   and exists(select from public.nd_staff s0 where s0.user_id=t.owner_id and s0.role='admin')
   order by s.due,t.id limit 100 for update of t skip locked
 loop
   if nd_dot_internal.queue_agenda(work.id,work.due,false) is not null then n:=n+1;end if;
 end loop;
 return n;
end $fn$;

-- Read only the fields needed by the adapter, from the agency staff tables.
-- The worker receives neither a browser credential nor unrestricted CRM rows.
create function nd_dot_internal.pick_keys(doc jsonb, fields text[]) returns jsonb
 language sql immutable set search_path='' as $fn$
 select coalesce(jsonb_object_agg(k,doc->k),'{}'::jsonb) from unnest(fields) k where doc ? k
$fn$;
create function public.nd_agenda_claim(p_ticket uuid) returns jsonb
 language plpgsql security definer set search_path='' as $fn$
declare a public.nd_dot_daily%rowtype; lease nd_dot_internal.agenda_jobs%rowtype;
 clients jsonb; props jsonb; profile jsonb; cols text[]; scope_id text:='7e0d4a11-0d01-4e0d-8ade-000000000001';
begin
 select t.* into a from public.nd_dot_daily t join nd_dot_internal.agenda_jobs j on j.item=t.id
 where j.ticket=p_ticket and not j.claimed and j.expires>now() and t.enabled and t.ready and t.kind is not null
 and exists (select from public.nd_staff s where s.user_id=t.owner_id and s.role='admin') for update of t;
 if not found then return null;end if;
 update nd_dot_internal.agenda_jobs set claimed=true,rule_hash=a.approved_hash
  where ticket=p_ticket and not claimed and expires>now() returning * into lease;
 if not found then return null;end if;
 select jsonb_build_object('instructions',payload#>>'{profile,instructions}','note',payload#>>'{profile,note}')
 into profile from public.nd_ted_spaces where owner_id=a.owner_id and space='dot';
 if a.kind='matches' then
   select jsonb_agg(jsonb_build_object('id',c.id,'data',nd_dot_internal.pick_keys(c.data,
    string_to_array('num cat city region hood type budget rooms areaMin floorPref must status stage confirmed selectionConfirmed excluded isOwner leadType',' '))))
    into clients from public.nd_clients c where coalesce(c.data->>'tenant_id',scope_id)=scope_id;
   clients:=coalesce(clients,'[]'::jsonb);
 end if;
 if a.kind in ('campaign','audit','matches') then
   cols:=string_to_array('code num deal status archived city region hood type price area rooms floor cond elevator terraces parking act available availability stage',' ');
   if a.kind in ('campaign','audit') then
      cols:=cols||string_to_array('title desc place exclusive pics cover videos tour fb portals address ownerPhone',' ');
   end if;
   select jsonb_agg(jsonb_build_object('id',p.id,'data',
    nd_dot_internal.pick_keys(p.data,cols)||
    case when a.kind='audit' and jsonb_typeof(p.data->'docs')='array'
    then jsonb_build_object('docs',(select jsonb_agg(jsonb_build_object('path',doc->>'path')) from jsonb_array_elements(p.data->'docs') doc))
    else '{}'::jsonb end) order by p.id) into props from public.nd_properties p
    where coalesce(p.data->>'tenant_id',scope_id)=scope_id and (a.kind='matches' or p.data->>'status'='Публикуван');
   props:=coalesce(props,'[]'::jsonb);
 end if;
 return jsonb_build_object('owner',a.owner_id,'id',a.id,'kind',a.kind,'title',a.title,'dry',lease.dry,
 'slot',lease.slot,'rules',a.rules,'prompt',a.prompt,'expected',a.approved_hash,'profile',profile,'state',a.run_state,
 'clients',clients,'properties',props,'invitation',a.delivery_text);
end $fn$;

-- Keep diagnostic checks separate from the user's scheduled run history.
create function public.nd_agenda_finish(p_ticket uuid,p_status text,p_text text,p_state jsonb,p_notify boolean)
 returns boolean language plpgsql security definer set search_path='' as $fn$
declare a public.nd_dot_daily%rowtype; lease nd_dot_internal.agenda_jobs%rowtype;
 send_it boolean; invite uuid;
begin
 if p_status is null or p_status not in ('blocked','partial','done','failed') or
    coalesce(length(btrim(p_text)),0) not between 1 and 20000 or
    jsonb_typeof(p_state) is distinct from 'object' or octet_length(p_state::text)>150000 then return false;end if;
 select t.* into a from public.nd_dot_daily t join nd_dot_internal.agenda_jobs j on j.item=t.id
 where j.ticket=p_ticket and j.claimed and j.expires>now() and t.enabled and t.ready and t.kind is not null
 and t.approved_hash=j.rule_hash and exists(select from public.nd_staff s where s.user_id=t.owner_id and s.role='admin')
 for update of t;
 if not found then return false;end if;
 delete from nd_dot_internal.agenda_jobs where ticket=p_ticket and claimed and expires>now() returning * into lease;
 if not found then return false;end if;
 if lease.dry then
   update public.nd_dot_daily set
     checked_at=now(), last_status=case when latest_at is not null then last_status when p_status='done' then 'waiting' else p_status end,
     details=case p_status when 'done' then 'Пробата премина. Очаква се изпълнение по график.'
       when 'partial' then 'Частична проба. '||p_text when 'failed' then 'Неуспешна проба. '||p_text
       else 'Пробата изисква съдействие. '||p_text end where id=a.id;
   return true;
 end if;
 send_it:=p_notify and (a.latest_text is distinct from p_text or a.kind in ('evening','audit','campaign') and a.latest_date is distinct from lease.slot::date);
 update public.nd_dot_daily set checked_at=now(),latest_at=now(),latest_date=lease.slot::date,
   last_status=p_status,latest_text=p_text,run_state=p_state,details='' where id=a.id;
 if send_it then
   insert into public.nd_dot_runs(owner_id,schedule_id,run_date,title,result)
     values(a.owner_id,a.id,lease.slot::date,a.title,p_text)
     on conflict(owner_id,schedule_id,run_date) do update set
        result=left(public.nd_dot_runs.result,30000)||E'\n\n'||to_char(lease.slot,'HH24:MI')||E'\n'||excluded.result,created_at=now();
   insert into nd_dot_internal.daily_notices(owner_id,daily_id,day,slot)
      values(a.owner_id,a.id,lease.slot::date,lease.slot::time) on conflict do nothing returning ticket into invite;
   if invite is not null then
     begin perform nd_dot_internal.deliver_notice(invite);
     exception when others then update nd_dot_internal.daily_notices set status='failed' where ticket=invite;
     end;
   end if;
 end if;
 return true;
end $fn$;
revoke all on function nd_dot_internal.agenda_toggle(),nd_dot_internal.agenda_slot(text,time,time,timestamp),
 nd_dot_internal.queue_agenda(uuid,timestamp,boolean),nd_dot_internal.daily_tick(),
 nd_dot_internal.pick_keys(jsonb,text[]),public.nd_agenda_claim(uuid),public.nd_agenda_finish(uuid,text,text,jsonb,boolean)
 from public,anon,authenticated;
grant execute on function public.nd_agenda_claim(uuid),public.nd_agenda_finish(uuid,text,text,jsonb,boolean) to service_role;
notify pgrst,'reload schema';
