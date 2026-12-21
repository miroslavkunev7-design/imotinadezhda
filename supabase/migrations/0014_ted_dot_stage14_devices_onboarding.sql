-- Stage 14: local desktop daemon, native mobile device bridge, personalized onboarding.
-- Additive only. Safe to apply twice. Do not run from CI against production.
-- Do not apply to live Supabase from this PR.

alter table public.profiles add column if not exists goals jsonb default '[]'::jsonb;
alter table public.profiles add column if not exists connectors jsonb default '[]'::jsonb;
alter table public.profiles add column if not exists autonomy jsonb default '{}'::jsonb;
alter table public.profiles add column if not exists onboarding_completed boolean default false;

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  kind text not null default 'desktop',
  name text,
  platform text,
  status text default 'pending',
  cert_fp text,
  capabilities jsonb default '[]'::jsonb,
  last_seen_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.device_credentials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  hmac_secret text,
  hmac_secret_hash text not null,
  pairing_code_hash text,
  paired boolean default false,
  mtls_fp text,
  expires_at timestamptz,
  created_at timestamptz default now()
);

alter table public.device_credentials add column if not exists hmac_secret text;
alter table public.device_credentials add column if not exists paired boolean default false;

create table if not exists public.device_heartbeats (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  seen_at timestamptz default now(),
  meta jsonb default '{}'::jsonb
);

create table if not exists public.device_commands (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  action text not null,
  tool text not null,
  args jsonb default '{}'::jsonb,
  approval_id uuid,
  status text default 'queued',
  result jsonb,
  fenced text,
  created_at timestamptz default now(),
  executed_at timestamptz,
  completed_at timestamptz
);

alter table public.device_commands add column if not exists completed_at timestamptz;

create table if not exists public.device_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  device_id uuid,
  action text,
  decision text,
  payload jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create table if not exists public.mobile_permissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  capability text not null,
  granted boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.mobile_push_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  platform text,
  token text,
  created_at timestamptz default now()
);

create table if not exists public.onboarding_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  name text,
  timezone text default 'Europe/Sofia',
  goals jsonb default '[]'::jsonb,
  connectors jsonb default '[]'::jsonb,
  boundaries jsonb default '[]'::jsonb,
  completed boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_devices_tenant_user on public.devices (tenant_id, user_id, updated_at desc);
create unique index if not exists idx_device_credentials_device on public.device_credentials (tenant_id, device_id);
create index if not exists idx_device_heartbeats_device on public.device_heartbeats (tenant_id, device_id, seen_at desc);
create index if not exists idx_device_commands_device on public.device_commands (tenant_id, device_id, status, created_at);
create index if not exists idx_device_audit_tenant on public.device_audit (tenant_id, user_id, created_at desc);
create unique index if not exists idx_mobile_permissions_cap on public.mobile_permissions (tenant_id, device_id, capability);
create index if not exists idx_mobile_push_tokens_device on public.mobile_push_tokens (tenant_id, device_id);
create unique index if not exists idx_onboarding_profiles_user on public.onboarding_profiles (tenant_id, user_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'devices_kind_chk') then
    alter table public.devices add constraint devices_kind_chk
      check (kind in ('desktop','mobile'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mobile_permissions_cap_chk') then
    alter table public.mobile_permissions add constraint mobile_permissions_cap_chk
      check (capability in ('home','health','reminders','alarms','calendar','contacts','location'));
  end if;
end $$;

alter table public.devices enable row level security;
alter table public.devices force row level security;
alter table public.device_credentials enable row level security;
alter table public.device_credentials force row level security;
alter table public.device_heartbeats enable row level security;
alter table public.device_heartbeats force row level security;
alter table public.device_commands enable row level security;
alter table public.device_commands force row level security;
alter table public.device_audit enable row level security;
alter table public.device_audit force row level security;
alter table public.mobile_permissions enable row level security;
alter table public.mobile_permissions force row level security;
alter table public.mobile_push_tokens enable row level security;
alter table public.mobile_push_tokens force row level security;
alter table public.onboarding_profiles enable row level security;
alter table public.onboarding_profiles force row level security;

drop policy if exists device_user_select on public.devices;
create policy device_user_select on public.devices
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists device_heartbeat_user_select on public.device_heartbeats;
create policy device_heartbeat_user_select on public.device_heartbeats
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists device_command_user_select on public.device_commands;
create policy device_command_user_select on public.device_commands
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists device_audit_user_select on public.device_audit;
create policy device_audit_user_select on public.device_audit
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists mobile_permission_user_select on public.mobile_permissions;
create policy mobile_permission_user_select on public.mobile_permissions
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists onboarding_profile_user_select on public.onboarding_profiles;
create policy onboarding_profile_user_select on public.onboarding_profiles
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.devices from public;
revoke all on public.device_credentials from public;
revoke all on public.device_heartbeats from public;
revoke all on public.device_commands from public;
revoke all on public.device_audit from public;
revoke all on public.mobile_permissions from public;
revoke all on public.mobile_push_tokens from public;
revoke all on public.onboarding_profiles from public;

revoke all on public.devices from authenticated, anon;
grant select (id, tenant_id, user_id, kind, name, platform, status, capabilities, last_seen_at, created_at, updated_at)
  on public.devices to authenticated;
grant all on public.devices to service_role;

revoke all on public.device_credentials from authenticated, anon;
grant all on public.device_credentials to service_role;

revoke all on public.device_heartbeats from authenticated, anon;
grant select (id, tenant_id, user_id, device_id, seen_at)
  on public.device_heartbeats to authenticated;
grant all on public.device_heartbeats to service_role;

revoke all on public.device_commands from authenticated, anon;
grant select (id, tenant_id, user_id, device_id, action, tool, status, approval_id, created_at, executed_at)
  on public.device_commands to authenticated;
grant all on public.device_commands to service_role;

revoke all on public.device_audit from authenticated, anon;
grant select (id, tenant_id, user_id, device_id, action, decision, created_at)
  on public.device_audit to authenticated;
grant all on public.device_audit to service_role;

revoke all on public.mobile_permissions from authenticated, anon;
grant select (id, tenant_id, user_id, device_id, capability, granted, created_at, updated_at)
  on public.mobile_permissions to authenticated;
grant all on public.mobile_permissions to service_role;

revoke all on public.mobile_push_tokens from authenticated, anon;
grant all on public.mobile_push_tokens to service_role;

revoke all on public.onboarding_profiles from authenticated, anon;
grant select (id, tenant_id, user_id, name, timezone, goals, connectors, boundaries, completed, created_at, updated_at)
  on public.onboarding_profiles to authenticated;
grant all on public.onboarding_profiles to service_role;

comment on table public.device_credentials is 'HMAC / pairing / mTLS secrets. Service role only.';
comment on column public.device_credentials.hmac_secret is 'Device HMAC secret. Service role only.';
comment on column public.device_credentials.hmac_secret_hash is 'Hashed device HMAC secret. Never returned to clients after pairing.';
comment on column public.device_commands.completed_at is 'When the local command finished. Service role writes.';
comment on column public.device_commands.fenced is 'Untrusted local device output, fenced for prompts. Service role only.';
comment on column public.mobile_push_tokens.token is 'APNS/FCM device token. Service role only.';
comment on table public.device_commands is 'Local desktop/mobile commands; execution requires a consumed approval.';
