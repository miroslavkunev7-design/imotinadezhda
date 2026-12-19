-- Stage 10: additive columns on existing routines / routine_runs / watchers / watcher_events / notifications.
-- Reuses 0001 tables. There is no watcher_rules table in 0001–0009; rules live on public.watchers.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.routines add column if not exists title text;
alter table public.routines add column if not exists timing text default 'exact';
alter table public.routines add column if not exists early_minutes int default 0;
alter table public.routines add column if not exists late_minutes int default 0;
alter table public.routines add column if not exists kind text default 'cron';
alter table public.routines add column if not exists status text default 'active';
alter table public.routines add column if not exists enabled bool default true;
alter table public.routines add column if not exists token_budget int;
alter table public.routines add column if not exists cost_budget numeric(10,5);
alter table public.routines add column if not exists tokens_used int default 0;
alter table public.routines add column if not exists filter jsonb default '{}'::jsonb;
alter table public.routines add column if not exists quiet_hours jsonb;
alter table public.routines add column if not exists last_run_at timestamptz;
alter table public.routines add column if not exists lock_until timestamptz;
alter table public.routines add column if not exists created_at timestamptz default now();
alter table public.routines add column if not exists updated_at timestamptz default now();

alter table public.routine_runs add column if not exists user_id uuid;
alter table public.routine_runs add column if not exists filter_decision text;
alter table public.routine_runs add column if not exists skip_reason text;
alter table public.routine_runs add column if not exists dedup_hash text;
alter table public.routine_runs add column if not exists slot_key text;
alter table public.routine_runs add column if not exists deferred bool default false;

alter table public.watchers add column if not exists kind text;
alter table public.watchers add column if not exists target jsonb default '{}'::jsonb;
alter table public.watchers add column if not exists timezone text default 'Europe/Sofia';
alter table public.watchers add column if not exists token_budget int;
alter table public.watchers add column if not exists cooldown_seconds int default 60;
alter table public.watchers add column if not exists dedup_ttl_seconds int default 3600;
alter table public.watchers add column if not exists critical_override bool default true;
alter table public.watchers add column if not exists created_at timestamptz default now();
alter table public.watchers add column if not exists updated_at timestamptz default now();

alter table public.watcher_events add column if not exists user_id uuid;
alter table public.watcher_events add column if not exists source text;
alter table public.watcher_events add column if not exists deferred bool default false;
alter table public.watcher_events add column if not exists expires_at timestamptz;

alter table public.notifications add column if not exists title text;
alter table public.notifications add column if not exists deferred bool default false;
alter table public.notifications add column if not exists score int;
alter table public.notifications add column if not exists routine_id uuid;
alter table public.notifications add column if not exists watcher_id uuid;

create index if not exists idx_routines_tenant_user on public.routines (tenant_id, user_id);
create index if not exists idx_routine_runs_tenant_user on public.routine_runs (tenant_id, user_id, started_at desc);
create index if not exists idx_watchers_tenant_user on public.watchers (tenant_id, user_id);
create index if not exists idx_watcher_events_tenant_user on public.watcher_events (tenant_id, user_id, created_at desc);
create index if not exists idx_notifications_tenant_user on public.notifications (tenant_id, user_id);
drop index if exists idx_routine_runs_slot;
create unique index if not exists idx_routine_runs_slot on public.routine_runs (tenant_id, routine_id, slot_key);

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'watcher_events_dedup_hash_key'
  ) then
    alter table public.watcher_events drop constraint watcher_events_dedup_hash_key;
  end if;
end $$;

create unique index if not exists idx_watcher_events_dedup_scope
  on public.watcher_events (tenant_id, user_id, dedup_hash)
  where dedup_hash is not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'routines_timing_chk') then
    alter table public.routines add constraint routines_timing_chk
      check (timing is null or timing in ('exact','flexible'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'routines_status_chk') then
    alter table public.routines add constraint routines_status_chk
      check (status is null or status in ('active','paused'));
  end if;
end $$;

drop policy if exists tenant_isolation_select on public.routines;
drop policy if exists tenant_isolation_insert on public.routines;
drop policy if exists tenant_isolation_update on public.routines;
drop policy if exists tenant_isolation_delete on public.routines;
drop policy if exists routine_user_select on public.routines;
create policy routine_user_select on public.routines
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.routine_runs;
drop policy if exists tenant_isolation_insert on public.routine_runs;
drop policy if exists tenant_isolation_update on public.routine_runs;
drop policy if exists tenant_isolation_delete on public.routine_runs;
drop policy if exists routine_run_user_select on public.routine_runs;
create policy routine_run_user_select on public.routine_runs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.watchers;
drop policy if exists tenant_isolation_insert on public.watchers;
drop policy if exists tenant_isolation_update on public.watchers;
drop policy if exists tenant_isolation_delete on public.watchers;
drop policy if exists watcher_user_select on public.watchers;
create policy watcher_user_select on public.watchers
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.watcher_events;
drop policy if exists tenant_isolation_insert on public.watcher_events;
drop policy if exists tenant_isolation_update on public.watcher_events;
drop policy if exists tenant_isolation_delete on public.watcher_events;
drop policy if exists watcher_event_user_select on public.watcher_events;
create policy watcher_event_user_select on public.watcher_events
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.notifications;
drop policy if exists tenant_isolation_insert on public.notifications;
drop policy if exists tenant_isolation_update on public.notifications;
drop policy if exists tenant_isolation_delete on public.notifications;
drop policy if exists notification_user_select on public.notifications;
create policy notification_user_select on public.notifications
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.routines from public;
revoke all on public.routine_runs from public;
revoke all on public.watchers from public;
revoke all on public.watcher_events from public;
revoke all on public.notifications from public;

revoke all on public.routines from authenticated, anon;
grant select (id, tenant_id, user_id, title, cron, timezone, timing, early_minutes, late_minutes, kind, status, enabled, token_budget, cost_budget, tokens_used, next_run, last_run_at, quiet_hours, created_at, updated_at)
  on public.routines to authenticated;
grant all on public.routines to service_role;

revoke all on public.routine_runs from authenticated, anon;
grant select (id, tenant_id, user_id, routine_id, status, tokens, filter_decision, skip_reason, deferred, started_at, finished_at, created_at)
  on public.routine_runs to authenticated;
grant all on public.routine_runs to service_role;

revoke all on public.watchers from authenticated, anon;
grant select (id, tenant_id, user_id, source, kind, priority_threshold, quiet_hours, max_per_hour, enabled, timezone, token_budget, cooldown_seconds, dedup_ttl_seconds, critical_override, created_at, updated_at)
  on public.watchers to authenticated;
grant all on public.watchers to service_role;

revoke all on public.watcher_events from authenticated, anon;
grant select (id, tenant_id, user_id, watcher_id, score, notified, deferred, source, expires_at, created_at)
  on public.watcher_events to authenticated;
grant all on public.watcher_events to service_role;

revoke all on public.notifications from authenticated, anon;
grant select (id, tenant_id, user_id, channel, title, deferred, score, sent_at)
  on public.notifications to authenticated;
grant all on public.notifications to service_role;

comment on column public.routines.prompt is 'Routine prompt. Service role writes; authenticated cannot select this column.';
comment on column public.routines.filter is 'Pre-LLM filter. Service role only.';
comment on column public.routine_runs.trigger_event is 'Untrusted trigger payload. Service role only; authenticated cannot select this column.';
comment on column public.routine_runs.output is 'Run output. Service role only.';
comment on column public.watcher_events.payload is 'Untrusted webhook/listing payload. Service role only.';
comment on column public.watcher_events.dedup_hash is 'SHA-256 dedup hash. Service role only.';
comment on column public.watchers.filter is 'Watcher filter. Service role only.';
comment on column public.watchers.target is 'Watcher target/baseline. Service role only.';
comment on column public.notifications.body is 'Notification body. Service role only.';
comment on table public.watchers is 'Stage 10 watcher rules. 0001 has watchers, not watcher_rules.';
