-- Stage 08: additive Cloud Computer columns on existing sandboxes / browser_sessions.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.sandboxes add column if not exists user_id uuid;
alter table public.sandboxes add column if not exists agent_id text default 'dot';
alter table public.sandboxes add column if not exists workspace_path text default '/workspace';
alter table public.sandboxes add column if not exists display text;
alter table public.sandboxes add column if not exists quota jsonb default '{}'::jsonb;
alter table public.sandboxes add column if not exists workspace_files jsonb default '[]'::jsonb;
alter table public.sandboxes add column if not exists stream_secret_enc bytea;
alter table public.sandboxes add column if not exists sleep_at timestamptz;
alter table public.sandboxes add column if not exists updated_at timestamptz default now();

alter table public.browser_sessions add column if not exists user_id uuid;
alter table public.browser_sessions add column if not exists agent_id text default 'dot';
alter table public.browser_sessions add column if not exists current_url text;
alter table public.browser_sessions add column if not exists takeover_state text default 'running';
alter table public.browser_sessions add column if not exists paused_reason text;
alter table public.browser_sessions add column if not exists display text;
alter table public.browser_sessions add column if not exists enc_cookies text;
alter table public.browser_sessions add column if not exists stream_secret_enc bytea;
alter table public.browser_sessions add column if not exists updated_at timestamptz default now();

create index if not exists idx_sandboxes_tenant_user on public.sandboxes (tenant_id, user_id);
create index if not exists idx_browser_sessions_tenant_user on public.browser_sessions (tenant_id, user_id);
create unique index if not exists uq_sandboxes_tenant_user
  on public.sandboxes (tenant_id, user_id);

-- Per-user isolation: tenant_id + auth.uid().
drop policy if exists tenant_isolation_select on public.sandboxes;
drop policy if exists tenant_isolation_insert on public.sandboxes;
drop policy if exists tenant_isolation_update on public.sandboxes;
drop policy if exists tenant_isolation_delete on public.sandboxes;
drop policy if exists sandbox_user_select on public.sandboxes;
drop policy if exists sandbox_user_insert on public.sandboxes;
drop policy if exists sandbox_user_update on public.sandboxes;
drop policy if exists sandbox_user_delete on public.sandboxes;

create policy sandbox_user_select on public.sandboxes
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy sandbox_user_insert on public.sandboxes
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy sandbox_user_update on public.sandboxes
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()))
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy sandbox_user_delete on public.sandboxes
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.browser_sessions;
drop policy if exists tenant_isolation_insert on public.browser_sessions;
drop policy if exists tenant_isolation_update on public.browser_sessions;
drop policy if exists tenant_isolation_delete on public.browser_sessions;
drop policy if exists browser_user_select on public.browser_sessions;
drop policy if exists browser_user_insert on public.browser_sessions;
drop policy if exists browser_user_update on public.browser_sessions;
drop policy if exists browser_user_delete on public.browser_sessions;

create policy browser_user_select on public.browser_sessions
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy browser_user_insert on public.browser_sessions
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy browser_user_update on public.browser_sessions
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()))
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy browser_user_delete on public.browser_sessions
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

-- Encrypted cookie / stream-secret columns stay unreadable to authenticated / anon.
revoke all on public.sandboxes from authenticated, anon;
grant select (id, tenant_id, user_id, task_id, provider, cpu, ram_mb, disk_gb, egress_policy, status, agent_id, workspace_path, display, quota, sleep_at, updated_at)
  on public.sandboxes to authenticated;
grant insert (id, tenant_id, user_id, task_id, provider, cpu, ram_mb, disk_gb, egress_policy, status, agent_id, workspace_path, display, quota)
  on public.sandboxes to authenticated;
grant update (provider, cpu, ram_mb, disk_gb, egress_policy, status, agent_id, workspace_path, display, quota, sleep_at, updated_at)
  on public.sandboxes to authenticated;
grant delete on public.sandboxes to authenticated;
grant all on public.sandboxes to service_role;

revoke all on public.browser_sessions from authenticated, anon;
grant select (id, tenant_id, user_id, sandbox_id, profile_path, takeover_url, status, agent_id, current_url, takeover_state, paused_reason, display, updated_at)
  on public.browser_sessions to authenticated;
grant insert (id, tenant_id, user_id, sandbox_id, profile_path, takeover_url, status, agent_id, current_url, takeover_state, display)
  on public.browser_sessions to authenticated;
grant update (profile_path, takeover_url, status, agent_id, current_url, takeover_state, paused_reason, display, updated_at)
  on public.browser_sessions to authenticated;
grant delete on public.browser_sessions to authenticated;
grant all on public.browser_sessions to service_role;

comment on column public.sandboxes.stream_secret_enc is 'Encrypted stream secret. Never grant SELECT to authenticated or anon.';
comment on column public.sandboxes.workspace_files is 'Durable /workspace snapshot for cold start. Service role writes; authenticated cannot select this column.';
comment on column public.browser_sessions.enc_cookies is 'AES-256-GCM sealed cookies. Never grant SELECT to authenticated or anon.';
comment on column public.browser_sessions.stream_secret_enc is 'Encrypted stream secret. Never grant SELECT to authenticated or anon.';
