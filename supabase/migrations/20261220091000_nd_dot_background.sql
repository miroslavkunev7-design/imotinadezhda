-- One staff member owns each work item. No browser tokens in the queue.
-- Only the server can claim a lease and see that item's approved context.
create table public.nd_dot_work (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid, title text not null check(length(btrim(title)) between 1 and 120),
  prompt text not null check(length(btrim(prompt)) between 1 and 6000),
  include_tasks boolean not null default false,
  cadence text not null check(cadence in ('once','daily','weekdays','weekly')),
  next_at timestamptz not null default now() check(isfinite(next_at)),
  enabled boolean not null default true,
  status text not null default 'queued' check(status in ('queued','running','done','error','paused')),
  result text, last_error text,
  created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index nd_dot_work_owner on public.nd_dot_work(owner_id,created_at desc);
create index nd_dot_work_due on public.nd_dot_work(next_at) where enabled and status='queued';
create unique index nd_dot_work_single on public.nd_dot_work(owner_id) where status='running';
alter table public.nd_dot_work enable row level security;
revoke all on public.nd_dot_work from public,anon,authenticated;
grant select,delete on public.nd_dot_work to authenticated;
grant insert (owner_id,project_id,title,prompt,include_tasks,cadence,next_at) on public.nd_dot_work to authenticated;
grant update (enabled) on public.nd_dot_work to authenticated;
create policy nd_dot_work_scope on public.nd_dot_work for all to authenticated
 using (owner_id=(select auth.uid()) and (select public.nd_is_staff()))
 with check (owner_id=(select auth.uid()) and (select public.nd_is_staff())
   and exists (select 1 from public.nd_ted_spaces s where s.owner_id=(select auth.uid()) and s.space='dot'
     and jsonb_typeof(s.payload->'profile')='object'));

create schema nd_dot_internal;
revoke all on schema nd_dot_internal from public,anon,authenticated;
create table nd_dot_internal.leases(
  item uuid primary key references public.nd_dot_work(id) on delete cascade,
  ticket uuid not null unique default gen_random_uuid(),expires timestamptz not null,
  claimed boolean not null default false
);
revoke all on nd_dot_internal.leases from public,anon,authenticated;
-- A pause invalidates even a worker already waiting for an AI response.
create function nd_dot_internal.enabled_change() returns trigger
 language plpgsql security definer set search_path='' as $fn$
begin
  if new.enabled is distinct from old.enabled then
    delete from nd_dot_internal.leases where item=old.id;
    new.status=case when new.enabled then 'queued' else 'paused' end;
    new.updated_at=now();
    if new.enabled then new.last_error=null;end if;
  end if;
  return new;
end $fn$;
create trigger nd_dot_work_toggle before update of enabled on public.nd_dot_work
 for each row when (current_user='authenticated') execute function nd_dot_internal.enabled_change();

-- Tick sends only a single-use ticket. No customer data or permanent credential in pg_net.
create function nd_dot_internal.dispatch() returns integer
 language plpgsql security invoker set search_path='' as $fn$
declare work record; token uuid; count_sent integer :=0;
begin
  if not pg_try_advisory_xact_lock(1267445218) then return 0;end if;
  update public.nd_dot_work w set status='error',enabled=false,updated_at=now(),
    last_error='Времето за обработка изтече. Можеш да пуснеш задачата отново.'
    where w.status='running' and not exists(
      select 1 from nd_dot_internal.leases l where l.item=w.id and l.expires>now());
  delete from nd_dot_internal.leases where expires<=now();
  for work in
    select w.id,w.owner_id from public.nd_dot_work w
     where w.status='queued' and w.enabled and w.next_at<=now()
       and exists (select 1 from public.nd_staff s where s.user_id=w.owner_id)
       and not exists(select 1 from public.nd_dot_work other where other.owner_id=w.owner_id and other.status='running')
     order by w.next_at,w.id limit 32 for update of w skip locked
  loop
    if exists(select 1 from public.nd_dot_work other where other.owner_id=work.owner_id and other.status='running') then continue; end if;
    update public.nd_dot_work set status='running',updated_at=now(),last_error=null where id=work.id;
    insert into nd_dot_internal.leases(item,expires) values(work.id,now()+interval '6 minutes') returning ticket into token;
    perform net.http_post(
      url:='https://imotinadezhda.bg/api/voice?fn=dot-worker',
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token::text),
      body:='{}'::jsonb,timeout_milliseconds:=285000);
    count_sent=count_sent+1;
  end loop;
  return count_sent;
end $fn$;

create function public.nd_dot_claim(p_ticket uuid) returns jsonb
 language plpgsql security definer set search_path='' as $fn$
declare job_id uuid; data jsonb;
begin
  update nd_dot_internal.leases set claimed=true where ticket=p_ticket and not claimed and expires>now()
   returning item into job_id;
  if job_id is null then return null;end if;
  select jsonb_build_object('owner',w.owner_id,'prompt',w.prompt,
    'profile',jsonb_build_object('name',left(s.payload#>>'{profile,name}',40),
      'model',left(s.payload#>>'{profile,model}',160),
      'instructions',left(s.payload#>>'{profile,instructions}',1500)),
    'project', (select left(p->>'instructions',900)
      from jsonb_array_elements(case when jsonb_typeof(s.payload->'projects')='array'
        then s.payload->'projects' else '[]'::jsonb end) p where p->>'id'=w.project_id::text limit 1),
    'tasks', case when w.include_tasks then
      (select jsonb_agg(a.row) from (
         select jsonb_build_object('title',left(t->>'title',120),'status',left(t->>'state',12),'due',left(t->>'due',10)) as row
         from jsonb_array_elements(case when jsonb_typeof(s.payload->'tasks')='array' then s.payload->'tasks' else '[]'::jsonb end) t
         where w.project_id is null or t->>'projectId'=w.project_id::text limit 100) a)
      else null end)
   into data from public.nd_dot_work w
    join public.nd_ted_spaces s on s.owner_id=w.owner_id and s.space='dot' and jsonb_typeof(s.payload->'profile')='object'
    join public.nd_staff m on m.user_id=w.owner_id
   where w.id=job_id and w.enabled and w.status='running';
  return data;
end $fn$;

create function public.nd_dot_finish(p_ticket uuid,p_result text,p_error text) returns boolean
 language plpgsql security definer set search_path='' as $fn$
declare w public.nd_dot_work%rowtype; bg timestamp; today timestamp:=now() at time zone 'Europe/Sofia'; next_bg timestamp; repeat_job boolean;
begin
  select j.* into w from public.nd_dot_work j join nd_dot_internal.leases l on j.id=l.item
   where l.ticket=p_ticket and l.claimed and l.expires>now() and j.enabled and j.status='running'
    and exists(select 1 from public.nd_staff s where s.user_id=j.owner_id) for update of j;
  if not found then return false;end if;
  delete from nd_dot_internal.leases where item=w.id and ticket=p_ticket;
  if not found then return false;end if;
  if coalesce(btrim(p_result),'')='' and p_error is null then p_error='Няма получен отговор.';end if;
  repeat_job:=w.cadence<>'once' and p_error is null;
  if repeat_job then
    bg:=w.next_at at time zone 'Europe/Sofia';
    next_bg:=today::date+bg::time;
    if w.cadence='weekly' then
      next_bg:=next_bg+((7+extract(isodow from bg)::int-extract(isodow from today)::int)%7)*interval '1 day';
    end if;
    if next_bg<=today then next_bg:=next_bg+case when w.cadence='weekly' then interval '7 days' else interval '1 day' end; end if;
    if w.cadence='weekdays' then
      while extract(isodow from next_bg)>5 loop next_bg:=next_bg+interval '1 day'; end loop;
    end if;
  end if;
  update public.nd_dot_work set updated_at=now(),enabled=repeat_job,
    next_at=coalesce(next_bg at time zone 'Europe/Sofia',w.next_at),
    result=case when p_error is null then left(p_result,65000) else w.result end,
    last_error=left(p_error,400),
    status=case when p_error is not null then 'error' when repeat_job then 'queued' else 'done' end where id=w.id;
  return true;
end $fn$;
revoke all on function nd_dot_internal.enabled_change(),nd_dot_internal.dispatch(),public.nd_dot_claim(uuid),public.nd_dot_finish(uuid,text,text) from public,anon,authenticated;
grant execute on function public.nd_dot_claim(uuid),public.nd_dot_finish(uuid,text,text) to service_role;
select cron.schedule('nd-personal-dot-work','* * * * *','select nd_dot_internal.dispatch()');
notify pgrst,'reload schema';
