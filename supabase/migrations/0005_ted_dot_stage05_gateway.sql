-- Stage 05: additive MCP gateway, skill run, and OAuth isolation columns.
-- Reuses connectors, oauth_credentials, tool_calls, skill_runs, tools, skills from 0001.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.connectors add column if not exists user_id uuid;
alter table public.connectors add column if not exists name text;
alter table public.connectors add column if not exists mcp_url text;
alter table public.connectors add column if not exists transport text;
alter table public.connectors add column if not exists health jsonb;
alter table public.connectors add column if not exists updated_at timestamptz default now();

alter table public.tools add column if not exists connector_id uuid;
alter table public.tools add column if not exists description text;
alter table public.tools add column if not exists enabled bool default true;

alter table public.tool_calls add column if not exists user_id uuid;
alter table public.tool_calls add column if not exists tool_name text;
alter table public.tool_calls add column if not exists status text;
alter table public.tool_calls add column if not exists created_at timestamptz default now();

alter table public.skill_runs add column if not exists user_id uuid;
alter table public.skill_runs add column if not exists status text;
alter table public.skill_runs add column if not exists created_at timestamptz default now();

alter table public.skills add column if not exists user_id uuid;
alter table public.skills add column if not exists description text;
alter table public.skills add column if not exists triggers text[];
alter table public.skills add column if not exists skill_md text;

alter table public.oauth_credentials add column if not exists created_at timestamptz default now();
alter table public.oauth_credentials add column if not exists provider text;

create index if not exists idx_connectors_tenant_user on public.connectors (tenant_id, user_id);
create index if not exists idx_tool_calls_tenant_user on public.tool_calls (tenant_id, user_id);
create index if not exists idx_skill_runs_tenant_user on public.skill_runs (tenant_id, user_id);
create index if not exists idx_oauth_credentials_tenant_user on public.oauth_credentials (tenant_id, user_id);
create index if not exists idx_tools_tenant_name on public.tools (tenant_id, name);
create index if not exists idx_skills_tenant_name on public.skills (tenant_id, name);

-- OAuth rows stay tenant-scoped and also bound to auth.uid(); tokens remain unreadable.
drop policy if exists tenant_isolation_select on public.oauth_credentials;
drop policy if exists tenant_isolation_insert on public.oauth_credentials;
drop policy if exists tenant_isolation_update on public.oauth_credentials;
drop policy if exists tenant_isolation_delete on public.oauth_credentials;
drop policy if exists oauth_user_select on public.oauth_credentials;
drop policy if exists oauth_user_insert on public.oauth_credentials;
drop policy if exists oauth_user_update on public.oauth_credentials;
drop policy if exists oauth_user_delete on public.oauth_credentials;

create policy oauth_user_select on public.oauth_credentials
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy oauth_user_insert on public.oauth_credentials
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy oauth_user_update on public.oauth_credentials
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()))
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy oauth_user_delete on public.oauth_credentials
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.oauth_credentials from authenticated, anon;
grant select (id, tenant_id, connector_id, user_id, kms_key_id, expires_at, created_at, provider) on public.oauth_credentials to authenticated;
grant insert (id, tenant_id, connector_id, user_id, kms_key_id, expires_at, provider) on public.oauth_credentials to authenticated;
grant update (kms_key_id, expires_at, provider) on public.oauth_credentials to authenticated;
grant delete on public.oauth_credentials to authenticated;
grant all on public.oauth_credentials to service_role;
