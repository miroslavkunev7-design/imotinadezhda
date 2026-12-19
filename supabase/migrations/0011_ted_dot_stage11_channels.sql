-- Stage 11: omnichannel communication.
-- Reuses public.channels from 0001. Adds channel_threads / channel_messages.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.channels add column if not exists user_id uuid;
alter table public.channels add column if not exists status text default 'active';
alter table public.channels add column if not exists created_at timestamptz default now();
alter table public.channels add column if not exists updated_at timestamptz default now();

create table if not exists public.channel_threads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  channel_id uuid references public.channels(id) on delete cascade,
  kind text,
  thread_key text not null,
  title text,
  status text default 'open',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.channel_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  channel_id uuid references public.channels(id) on delete set null,
  thread_id uuid references public.channel_threads(id) on delete cascade,
  direction text,
  external_id text,
  body text,
  fenced text,
  status text default 'received',
  created_at timestamptz default now()
);

create index if not exists idx_channels_tenant_user on public.channels (tenant_id, user_id);
create index if not exists idx_channel_threads_tenant_user on public.channel_threads (tenant_id, user_id, updated_at desc);
create unique index if not exists idx_channel_threads_key
  on public.channel_threads (tenant_id, user_id, kind, thread_key);
create index if not exists idx_channel_messages_thread on public.channel_messages (tenant_id, user_id, thread_id, created_at);
create unique index if not exists idx_channel_messages_ext
  on public.channel_messages (tenant_id, user_id, channel_id, external_id)
  where external_id is not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'channel_threads_scope_key') then
    alter table public.channel_threads
      add constraint channel_threads_scope_key unique (tenant_id, user_id, kind, thread_key);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'channels_status_chk') then
    alter table public.channels add constraint channels_status_chk
      check (status is null or status in ('active','paused','disabled'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'channel_threads_status_chk') then
    alter table public.channel_threads add constraint channel_threads_status_chk
      check (status is null or status in ('open','closed','archived'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'channel_messages_dir_chk') then
    alter table public.channel_messages add constraint channel_messages_dir_chk
      check (direction is null or direction in ('in','out'));
  end if;
end $$;

alter table public.channels enable row level security;
alter table public.channels force row level security;
alter table public.channel_threads enable row level security;
alter table public.channel_threads force row level security;
alter table public.channel_messages enable row level security;
alter table public.channel_messages force row level security;

drop policy if exists tenant_isolation_select on public.channels;
drop policy if exists tenant_isolation_insert on public.channels;
drop policy if exists tenant_isolation_update on public.channels;
drop policy if exists tenant_isolation_delete on public.channels;
drop policy if exists channel_user_select on public.channels;
create policy channel_user_select on public.channels
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists channel_thread_user_select on public.channel_threads;
create policy channel_thread_user_select on public.channel_threads
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists channel_message_user_select on public.channel_messages;
create policy channel_message_user_select on public.channel_messages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.channels from public;
revoke all on public.channel_threads from public;
revoke all on public.channel_messages from public;

revoke all on public.channels from authenticated, anon;
grant select (id, tenant_id, user_id, kind, external_id, status, created_at, updated_at)
  on public.channels to authenticated;
grant all on public.channels to service_role;

revoke all on public.channel_threads from authenticated, anon;
grant select (id, tenant_id, user_id, channel_id, kind, thread_key, title, status, created_at, updated_at)
  on public.channel_threads to authenticated;
grant all on public.channel_threads to service_role;

revoke all on public.channel_messages from authenticated, anon;
grant select (id, tenant_id, user_id, channel_id, thread_id, direction, external_id, status, created_at)
  on public.channel_messages to authenticated;
grant all on public.channel_messages to service_role;

comment on column public.channels.config is 'Channel secrets and provider config. Service role only; authenticated cannot select this column.';
comment on column public.channel_messages.body is 'Untrusted inbound/outbound body. Service role only.';
comment on column public.channel_messages.fenced is 'Fenced untrusted content. Service role only.';
comment on table public.channel_threads is 'Stage 11 thread_key mapping per tenant+user.';
comment on table public.channel_messages is 'Stage 11 channel messages; writes are service_role and scoped by tenant_id+user_id.';
