-- Only the current authenticated staff user may read or change their workspace.
-- Separate revision counters prevent two browser windows from overwriting each other.
create table public.nd_ted_spaces (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  space text not null check (space in ('chat','dot')),
  version integer not null check (version>0),
  payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=12582912),
  primary key (owner_id,space)
);
create table public.nd_dot_schedules (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 500),
  kind text not null check (kind in ('reminder','summary')),
  at_time time not null,
  starts_on date not null,
  cadence text not null check (cadence in ('daily','weekdays','weekly','once')),
  enabled boolean not null default true,
  last_run date,
  created_at timestamptz not null default now(),
  primary key (owner_id,id)
);
create table public.nd_dot_runs (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  schedule_id uuid not null,
  title text not null,
  result text not null,
  created_at timestamptz not null default now(),
  run_date date not null,
  primary key (owner_id,id),
  unique (owner_id,schedule_id,run_date)
);
create index nd_dot_runs_recent on public.nd_dot_runs (owner_id,created_at desc);
alter table public.nd_ted_spaces enable row level security;
alter table public.nd_dot_schedules enable row level security;
alter table public.nd_dot_runs enable row level security;
revoke all on public.nd_ted_spaces,public.nd_dot_schedules,public.nd_dot_runs from public,anon,authenticated;
grant select,insert,update on public.nd_ted_spaces to authenticated;
grant select,insert,update,delete on public.nd_dot_schedules to authenticated;
grant select on public.nd_dot_runs to authenticated;
create policy nd_ted_private on public.nd_ted_spaces for all to authenticated
  using (owner_id=(select auth.uid()) and (select public.nd_is_staff()))
  with check (owner_id=(select auth.uid()) and (select public.nd_is_staff()));
create policy nd_dot_schedules_private on public.nd_dot_schedules for all to authenticated
  using (owner_id=(select auth.uid()) and (select public.nd_is_staff()))
  with check (owner_id=(select auth.uid()) and (select public.nd_is_staff()));
create policy nd_dot_runs_private on public.nd_dot_runs for select to authenticated
  using (owner_id=(select auth.uid()) and (select public.nd_is_staff()));

insert into storage.buckets(id,name,public,file_size_limit)
values ('nd-dot-files','nd-dot-files',false,20971520);
-- Apply the owner check even in the presence of unrelated, permissive CRM storage policies.
create policy nd_dot_guard on storage.objects as restrictive for all to authenticated
 using (bucket_id<>'nd-dot-files' or (split_part(name,'/',1)=(select auth.uid())::text and (select public.nd_is_staff())))
 with check (bucket_id<>'nd-dot-files' or (split_part(name,'/',1)=(select auth.uid())::text and (select public.nd_is_staff())));
create policy nd_dot_file_read on storage.objects for select to authenticated
 using (bucket_id='nd-dot-files' and split_part(name,'/',1)=(select auth.uid())::text and (select public.nd_is_staff()));
create policy nd_dot_file_add on storage.objects for insert to authenticated
 with check (bucket_id='nd-dot-files' and split_part(name,'/',1)=(select auth.uid())::text and (select public.nd_is_staff()));
create policy nd_dot_file_remove on storage.objects for delete to authenticated
 using (bucket_id='nd-dot-files' and split_part(name,'/',1)=(select auth.uid())::text and (select public.nd_is_staff()));

-- Non-interactive private reminders and reports run even with every browser closed.
-- Never forward broker text to the shared notifications table, email or an external service.
create function public.nd_dot_dispatch() returns integer
language plpgsql security invoker set search_path='' as $dot$
declare
  clock_bg timestamp := now() at time zone 'Europe/Sofia';
  today date := clock_bg::date;
  amount integer := 0;
begin
  with due as (
    update public.nd_dot_schedules s set last_run=today, enabled=(cadence<>'once')
    where s.enabled and s.starts_on<=today and (s.last_run is null or s.last_run<today)
      and exists(select from public.nd_staff where user_id=s.owner_id)
      and ((s.cadence='once' and s.starts_on<today) or s.at_time<=clock_bg::time)
      and (s.cadence in ('daily','once')
         or s.cadence='weekdays' and extract(isodow from today)<=5
         or s.cadence='weekly' and (today-s.starts_on)%7=0)
    returning s.*
  )
  insert into public.nd_dot_runs (owner_id,schedule_id,title,result,run_date)
  select d.owner_id,d.id,d.title,
   case when d.kind='reminder' then 'Напомняне за '||to_char(d.at_time,'HH24:MI')||' · '||d.title
    else (select 'Общо '||count(*)||' · Завършени '||count(*) filter(where t->>'state'='done')
      ||' · За изпълнение '||count(*) filter(where t->>'state' in ('pending','running'))
      ||' · Просрочени '||count(*) filter(where t->>'state'='pending' and t->>'due' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and t->>'due'<today::text)
      from jsonb_array_elements(case when jsonb_typeof(w.payload->'tasks')='array' then w.payload->'tasks' else '[]'::jsonb end) t)
   end, today
  from due d left join public.nd_ted_spaces w on w.owner_id=d.owner_id and w.space='dot'
  on conflict (owner_id,schedule_id,run_date) do nothing;
  get diagnostics amount = row_count;
  return amount;
end $dot$;
revoke all on function public.nd_dot_dispatch() from public,anon,authenticated;
select cron.schedule('nd-private-dot-reminders','*/5 * * * *','select public.nd_dot_dispatch()');
notify pgrst,'reload schema';
