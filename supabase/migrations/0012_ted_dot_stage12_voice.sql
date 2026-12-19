-- Stage 12: realtime voice, outbound phone, meetings, voice memos.
-- Reuses public.phone_calls / meetings / voice_memos from 0001.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

create table if not exists public.phone_calls (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id),
  to_number text,
  purpose text,
  status text,
  twilio_sid text,
  transcript jsonb,
  summary text,
  duration_s int,
  created_at timestamptz default now()
);

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id),
  platform text,
  join_url text,
  bot_id text,
  status text,
  transcript jsonb,
  summary text,
  created_at timestamptz default now()
);

create table if not exists public.voice_memos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id),
  storage_path text,
  transcript text,
  actions jsonb,
  created_at timestamptz default now()
);

alter table public.phone_calls add column if not exists approval_id uuid;
alter table public.phone_calls add column if not exists updated_at timestamptz default now();
alter table public.phone_calls add column if not exists fenced text;

alter table public.meetings add column if not exists updated_at timestamptz default now();
alter table public.meetings add column if not exists action_items jsonb;
alter table public.meetings add column if not exists fenced text;
alter table public.meetings add column if not exists recording_url text;

alter table public.voice_memos add column if not exists status text default 'uploaded';
alter table public.voice_memos add column if not exists updated_at timestamptz default now();
alter table public.voice_memos add column if not exists fenced text;

create table if not exists public.voice_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  event_id text not null,
  kind text,
  created_at timestamptz default now()
);

create table if not exists public.voice_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  provider text,
  model text,
  expires_at timestamptz,
  interrupted boolean default false,
  created_at timestamptz default now()
);

create index if not exists idx_phone_calls_tenant on public.phone_calls (tenant_id);
create index if not exists idx_phone_calls_tenant_user on public.phone_calls (tenant_id, user_id, created_at desc);
create unique index if not exists idx_phone_calls_sid
  on public.phone_calls (twilio_sid)
  where twilio_sid is not null;
create index if not exists idx_meetings_tenant on public.meetings (tenant_id);
create index if not exists idx_meetings_tenant_user on public.meetings (tenant_id, user_id, created_at desc);
create unique index if not exists idx_meetings_bot
  on public.meetings (bot_id)
  where bot_id is not null;
create index if not exists idx_voice_memos_tenant on public.voice_memos (tenant_id);
create index if not exists idx_voice_memos_tenant_user on public.voice_memos (tenant_id, user_id, created_at desc);
create unique index if not exists idx_voice_events_dedup
  on public.voice_events (tenant_id, user_id, event_id);
create index if not exists idx_voice_sessions_tenant_user
  on public.voice_sessions (tenant_id, user_id, created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'meetings_platform_chk') then
    alter table public.meetings add constraint meetings_platform_chk
      check (platform is null or platform in ('meet','zoom','teams'));
  end if;
end $$;

alter table public.phone_calls enable row level security;
alter table public.phone_calls force row level security;
alter table public.meetings enable row level security;
alter table public.meetings force row level security;
alter table public.voice_memos enable row level security;
alter table public.voice_memos force row level security;
alter table public.voice_events enable row level security;
alter table public.voice_events force row level security;
alter table public.voice_sessions enable row level security;
alter table public.voice_sessions force row level security;

drop policy if exists tenant_isolation_select on public.phone_calls;
drop policy if exists tenant_isolation_insert on public.phone_calls;
drop policy if exists tenant_isolation_update on public.phone_calls;
drop policy if exists tenant_isolation_delete on public.phone_calls;
drop policy if exists phone_call_user_select on public.phone_calls;
create policy phone_call_user_select on public.phone_calls
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.meetings;
drop policy if exists tenant_isolation_insert on public.meetings;
drop policy if exists tenant_isolation_update on public.meetings;
drop policy if exists tenant_isolation_delete on public.meetings;
drop policy if exists meeting_user_select on public.meetings;
create policy meeting_user_select on public.meetings
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.voice_memos;
drop policy if exists tenant_isolation_insert on public.voice_memos;
drop policy if exists tenant_isolation_update on public.voice_memos;
drop policy if exists tenant_isolation_delete on public.voice_memos;
drop policy if exists voice_memo_user_select on public.voice_memos;
create policy voice_memo_user_select on public.voice_memos
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists voice_event_user_select on public.voice_events;
create policy voice_event_user_select on public.voice_events
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists voice_session_user_select on public.voice_sessions;
create policy voice_session_user_select on public.voice_sessions
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.phone_calls from public;
revoke all on public.meetings from public;
revoke all on public.voice_memos from public;
revoke all on public.voice_events from public;
revoke all on public.voice_sessions from public;

revoke all on public.phone_calls from authenticated, anon;
grant select (id, tenant_id, user_id, to_number, purpose, status, duration_s, approval_id, created_at, updated_at)
  on public.phone_calls to authenticated;
grant all on public.phone_calls to service_role;

revoke all on public.meetings from authenticated, anon;
grant select (id, tenant_id, user_id, platform, status, bot_id, created_at, updated_at)
  on public.meetings to authenticated;
grant all on public.meetings to service_role;

revoke all on public.voice_memos from authenticated, anon;
grant select (id, tenant_id, user_id, status, created_at, updated_at)
  on public.voice_memos to authenticated;
grant all on public.voice_memos to service_role;

revoke all on public.voice_events from authenticated, anon;
grant select (id, tenant_id, user_id, event_id, kind, created_at)
  on public.voice_events to authenticated;
grant all on public.voice_events to service_role;

revoke all on public.voice_sessions from authenticated, anon;
grant select (id, tenant_id, user_id, provider, model, expires_at, interrupted, created_at)
  on public.voice_sessions to authenticated;
grant all on public.voice_sessions to service_role;

comment on column public.phone_calls.transcript is 'Call transcript. Service role only.';
comment on column public.phone_calls.twilio_sid is 'Twilio Call SID. Service role only.';
comment on column public.phone_calls.summary is 'Call summary. Service role only.';
comment on column public.meetings.transcript is 'Untrusted meeting transcript. Service role only.';
comment on column public.meetings.join_url is 'Meeting join URL. Service role only.';
comment on column public.meetings.recording_url is 'Recording URL. Service role only.';
comment on column public.voice_memos.transcript is 'Memo transcript. Service role only.';
comment on column public.voice_memos.storage_path is 'Storage path. Service role only.';
comment on table public.voice_events is 'Stage 12 webhook/event dedup; writes are service_role.';
comment on table public.voice_sessions is 'Stage 12 realtime session metadata without secrets or tokens.';
