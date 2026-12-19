-- Stage 09: additive columns on existing subagent_runs / teammates / group_rooms / agent_messages.
-- Reuses 0001 tables. No `agents` or `group_room_members` tables in 0001–0008; membership stays group_rooms.members.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.subagent_runs add column if not exists user_id uuid;
alter table public.subagent_runs add column if not exists parent_run_id uuid;
alter table public.subagent_runs add column if not exists budget_tokens int;
alter table public.subagent_runs add column if not exists budget_cost_usd numeric(10,5);
alter table public.subagent_runs add column if not exists budget_steps int;
alter table public.subagent_runs add column if not exists steps int default 0;
alter table public.subagent_runs add column if not exists cost_usd numeric(10,5) default 0;
alter table public.subagent_runs add column if not exists error text;
alter table public.subagent_runs add column if not exists started_at timestamptz;
alter table public.subagent_runs add column if not exists finished_at timestamptz;
alter table public.subagent_runs add column if not exists canceled_at timestamptz;
alter table public.subagent_runs add column if not exists updated_at timestamptz default now();

alter table public.teammates add column if not exists persona text;
alter table public.teammates add column if not exists status text default 'idle';
alter table public.teammates add column if not exists last_wake_at timestamptz;
alter table public.teammates add column if not exists wake_count int default 0;
alter table public.teammates add column if not exists updated_at timestamptz default now();

alter table public.group_rooms add column if not exists owner_user_id uuid;
alter table public.group_rooms add column if not exists updated_at timestamptz default now();

alter table public.agent_messages add column if not exists user_id uuid;
alter table public.agent_messages add column if not exists queued bool default false;
alter table public.agent_messages add column if not exists woken_at timestamptz;
alter table public.agent_messages add column if not exists status text default 'persisted';

create index if not exists idx_subagent_runs_tenant_user on public.subagent_runs (tenant_id, user_id);
create index if not exists idx_subagent_runs_task on public.subagent_runs (tenant_id, task_id, status);
create index if not exists idx_teammates_tenant_owner on public.teammates (tenant_id, owner_user_id);
create index if not exists idx_agent_messages_room on public.agent_messages (tenant_id, room_id, created_at);
create index if not exists idx_agent_messages_queued on public.agent_messages (tenant_id, to_teammate, queued, priority);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'subagent_runs_status_chk'
  ) then
    alter table public.subagent_runs
      add constraint subagent_runs_status_chk
      check (status is null or status in ('queued','running','completed','failed','canceled'));
  end if;
end $$;

-- Tighten 0001 CRUD grants: authenticated may SELECT non-secret columns only.
drop policy if exists tenant_isolation_select on public.subagent_runs;
drop policy if exists tenant_isolation_insert on public.subagent_runs;
drop policy if exists tenant_isolation_update on public.subagent_runs;
drop policy if exists tenant_isolation_delete on public.subagent_runs;
drop policy if exists subagent_user_select on public.subagent_runs;
create policy subagent_user_select on public.subagent_runs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.teammates;
drop policy if exists tenant_isolation_insert on public.teammates;
drop policy if exists tenant_isolation_update on public.teammates;
drop policy if exists tenant_isolation_delete on public.teammates;
drop policy if exists teammate_owner_select on public.teammates;
create policy teammate_owner_select on public.teammates
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and owner_user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.group_rooms;
drop policy if exists tenant_isolation_insert on public.group_rooms;
drop policy if exists tenant_isolation_update on public.group_rooms;
drop policy if exists tenant_isolation_delete on public.group_rooms;
drop policy if exists room_owner_select on public.group_rooms;
create policy room_owner_select on public.group_rooms
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and owner_user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.agent_messages;
drop policy if exists tenant_isolation_insert on public.agent_messages;
drop policy if exists tenant_isolation_update on public.agent_messages;
drop policy if exists tenant_isolation_delete on public.agent_messages;
drop policy if exists message_user_select on public.agent_messages;
create policy message_user_select on public.agent_messages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.subagent_runs from public;
revoke all on public.teammates from public;
revoke all on public.group_rooms from public;
revoke all on public.agent_messages from public;

revoke all on public.subagent_runs from authenticated, anon;
grant select (id, tenant_id, user_id, task_id, parent_run_id, kind, status, tokens, budget_tokens, budget_cost_usd, budget_steps, steps, cost_usd, error, started_at, finished_at, canceled_at, created_at, updated_at)
  on public.subagent_runs to authenticated;
grant all on public.subagent_runs to service_role;

revoke all on public.teammates from authenticated, anon;
grant select (id, tenant_id, bot_name, role, owner_user_id, wake_policy, persona, status, last_wake_at, wake_count, created_at, updated_at)
  on public.teammates to authenticated;
grant all on public.teammates to service_role;

revoke all on public.group_rooms from authenticated, anon;
grant select (id, tenant_id, name, members, owner_user_id, created_at, updated_at)
  on public.group_rooms to authenticated;
grant all on public.group_rooms to service_role;

revoke all on public.agent_messages from authenticated, anon;
grant select (id, tenant_id, user_id, room_id, from_teammate, to_teammate, priority, queued, status, read_at, woken_at, created_at)
  on public.agent_messages to authenticated;
grant all on public.agent_messages to service_role;

comment on column public.subagent_runs.input is 'Untrusted child input. Service role writes; authenticated cannot select this column.';
comment on column public.subagent_runs.result is 'Structured child summary. Service role writes; authenticated cannot select this column.';
comment on column public.teammates.config is 'Bot config. Service role only; authenticated cannot select this column.';
comment on column public.agent_messages.body is 'Untrusted teammate/group message body. Service role only; authenticated cannot select this column.';
comment on table public.group_rooms is 'Membership is stored in group_rooms.members (0001). Stage 09 does not add group_room_members.';
