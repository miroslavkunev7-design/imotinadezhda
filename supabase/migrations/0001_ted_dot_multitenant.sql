-- Ted Dot Stage 01: multi-tenant schema + RLS.
-- Source of truth: ted-dot-schema.sql (42 tables). Idempotent and safe to re-run.
-- Do not apply this file to production from CI. Apply in Supabase after review.
-- Default tenant «Имоти Надежда» keeps the live CRM compatible.

create extension if not exists vector;

create table if not exists tenants (id uuid primary key default gen_random_uuid(), name text not null, plan text default 'free', created_at timestamptz default now());

-- Default tenant must exist before ALTER TABLE ... tenant_id DEFAULT on live CRM tables.
insert into tenants (id, name, plan)
values ('7e0d4a11-0d01-4e0d-8ade-000000000001', 'Имоти Надежда', 'crm')
on conflict (id) do update set name = excluded.name;

create table if not exists profiles (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid not null references auth.users(id), dot_name text, avatar_url text, timezone text default 'Europe/Sofia', boundaries jsonb default '[]');
-- Live CRM already has public.profiles without Ted Dot columns. CREATE TABLE IF NOT EXISTS
-- leaves that table unchanged, so add missing columns before any index, policy, or function
-- reads them. Existing CRM columns (full_name, phone, crm_background_url, crm_theme, ...) stay.
alter table public.profiles add column if not exists tenant_id uuid references public.tenants(id) default '7e0d4a11-0d01-4e0d-8ade-000000000001';
alter table public.profiles add column if not exists user_id uuid;
alter table public.profiles add column if not exists dot_name text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists timezone text default 'Europe/Sofia';
alter table public.profiles add column if not exists boundaries jsonb default '[]'::jsonb;
do $$
begin
  -- Ted Dot inserts omit profiles.id; live CRM tables may have no default on id.
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'id' and column_default is null
  ) then
    alter table public.profiles alter column id set default gen_random_uuid();
  end if;
end $$;
update public.profiles set tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001' where tenant_id is null;
do $$
begin
  -- CRM profiles.id is the auth user id. Fill user_id when that mapping is valid.
  if to_regclass('auth.users') is not null then
    update public.profiles p
    set user_id = p.id
    where p.user_id is null
      and exists (select 1 from auth.users u where u.id = p.id);
  end if;
end $$;
create index if not exists idx_profiles_tenant on profiles(tenant_id);
create table if not exists tenant_members (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid not null references auth.users(id), role text check (role in ('owner','admin','member','viewer')));
create index if not exists idx_tenant_members_tenant on tenant_members(tenant_id);
create table if not exists conversations (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid references auth.users(id), title text, channel text, created_at timestamptz default now());
create index if not exists idx_conversations_tenant on conversations(tenant_id);
create table if not exists messages (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, conversation_id uuid references conversations(id) on delete cascade, role text, content jsonb, tokens int, created_at timestamptz default now());
create index if not exists idx_messages_tenant on messages(tenant_id);
create table if not exists memories (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, kind text, content text, embedding vector(1536), tsv tsvector generated always as (to_tsvector('simple',content)) stored, importance real default 0.5, pinned bool default false, superseded_by uuid references memories(id), source text, created_at timestamptz default now());
create index if not exists idx_memories_tenant on memories(tenant_id);
create table if not exists memory_links (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, from_id uuid references memories(id), to_id uuid references memories(id), relation text);
create index if not exists idx_memory_links_tenant on memory_links(tenant_id);
create table if not exists tasks (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, title text, status text, workflow_id text, parent_task_id uuid references tasks(id), budget_tokens int, created_at timestamptz default now());
-- Live CRM already has public.tasks without Ted Dot columns. Keep assignee_id, client_id,
-- property_id, due_at, description, priority, created_by and the rest of the CRM shape.
alter table public.tasks add column if not exists tenant_id uuid references public.tenants(id) default '7e0d4a11-0d01-4e0d-8ade-000000000001';
alter table public.tasks add column if not exists user_id uuid;
alter table public.tasks add column if not exists title text;
alter table public.tasks add column if not exists status text;
alter table public.tasks add column if not exists workflow_id text;
alter table public.tasks add column if not exists parent_task_id uuid references public.tasks(id);
alter table public.tasks add column if not exists budget_tokens int;
alter table public.tasks add column if not exists created_at timestamptz default now();
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'tasks' and column_name = 'id' and column_default is null
  ) then
    alter table public.tasks alter column id set default gen_random_uuid();
  end if;
end $$;
update public.tasks set tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001' where tenant_id is null;
create index if not exists idx_tasks_tenant on tasks(tenant_id);
create table if not exists task_steps (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, task_id uuid references tasks(id) on delete cascade, idx int, kind text, input jsonb, output jsonb, checkpoint jsonb, status text);
create index if not exists idx_task_steps_tenant on task_steps(tenant_id);
create table if not exists approvals (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, task_id uuid references tasks(id), action jsonb, state text check (state in ('pending','approved','rejected','expired','resumed','aborted')) default 'pending', expires_at timestamptz, decided_by uuid);
create index if not exists idx_approvals_tenant on approvals(tenant_id);
create table if not exists skills (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, name text, version text, manifest jsonb, package_url text, enabled bool default true);
create index if not exists idx_skills_tenant on skills(tenant_id);
create table if not exists skill_runs (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, skill_id uuid references skills(id), task_id uuid references tasks(id), result jsonb);
create index if not exists idx_skill_runs_tenant on skill_runs(tenant_id);
create table if not exists tools (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, name text, mcp_server text, schema jsonb, scope text check (scope in ('read','write','send','delete')));
create index if not exists idx_tools_tenant on tools(tenant_id);
create table if not exists tool_calls (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, task_id uuid references tasks(id), tool_id uuid references tools(id), args jsonb, result jsonb, latency_ms int);
create index if not exists idx_tool_calls_tenant on tool_calls(tenant_id);
create table if not exists connectors (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, provider text, status text, config jsonb, is_core bool default true);
create index if not exists idx_connectors_tenant on connectors(tenant_id);
create table if not exists oauth_credentials (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, connector_id uuid references connectors(id), user_id uuid, enc_access_token bytea, enc_refresh_token bytea, kms_key_id text, expires_at timestamptz);
create index if not exists idx_oauth_credentials_tenant on oauth_credentials(tenant_id);
create table if not exists sandboxes (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, task_id uuid references tasks(id), provider text, cpu int, ram_mb int, disk_gb int, egress_policy jsonb, status text);
create index if not exists idx_sandboxes_tenant on sandboxes(tenant_id);
create table if not exists browser_sessions (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, sandbox_id uuid references sandboxes(id), profile_path text, takeover_url text, status text);
create index if not exists idx_browser_sessions_tenant on browser_sessions(tenant_id);
create table if not exists files (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, owner_id uuid, path text, mime text, size bigint, storage_key text);
create index if not exists idx_files_tenant on files(tenant_id);
create table if not exists artifacts (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, task_id uuid references tasks(id), kind text, data jsonb);
create index if not exists idx_artifacts_tenant on artifacts(tenant_id);
create table if not exists pages (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, title text, ydoc bytea, owner_id uuid, share jsonb default '{}');
create index if not exists idx_pages_tenant on pages(tenant_id);
create table if not exists watchers (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, source text, filter jsonb, priority_threshold int default 60, quiet_hours jsonb, max_per_hour int default 5, enabled bool default true);
create index if not exists idx_watchers_tenant on watchers(tenant_id);
create table if not exists watcher_events (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, watcher_id uuid references watchers(id), dedup_hash text unique, payload jsonb, score int, notified bool default false, created_at timestamptz default now());
create index if not exists idx_watcher_events_tenant on watcher_events(tenant_id);
create table if not exists notifications (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, channel text, body text, sent_at timestamptz);
create index if not exists idx_notifications_tenant on notifications(tenant_id);
create table if not exists channels (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, kind text, external_id text, config jsonb);
create index if not exists idx_channels_tenant on channels(tenant_id);
create table if not exists routines (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, cron text, timezone text, prompt text, next_run timestamptz);
create index if not exists idx_routines_tenant on routines(tenant_id);
create table if not exists quotas (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, llm_tokens bigint, browser_minutes int, compute_hours real, period_start date);
create index if not exists idx_quotas_tenant on quotas(tenant_id);
create table if not exists usage_events (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid, kind text, model text, tokens_in int, tokens_out int, tokens_cached int, cost_usd numeric(10,5), created_at timestamptz default now());
create index if not exists idx_usage_events_tenant on usage_events(tenant_id);
create table if not exists subscriptions (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, stripe_customer_id text, stripe_sub_id text, plan text, status text);
create index if not exists idx_subscriptions_tenant on subscriptions(tenant_id);
create table if not exists audit_logs (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, actor uuid, action text, target text, meta jsonb, created_at timestamptz default now());
create index if not exists idx_audit_logs_tenant on audit_logs(tenant_id);
create table if not exists eval_runs (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, scenario text, passed bool, score real, trace_url text, created_at timestamptz default now());
create index if not exists idx_eval_runs_tenant on eval_runs(tenant_id);

-- Grok Bot unified tables
create table if not exists routine_runs (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, routine_id uuid references routines(id) on delete cascade, trigger_event jsonb, status text check (status in ('queued','running','succeeded','failed','skipped')), output jsonb, tokens int, started_at timestamptz, finished_at timestamptz, created_at timestamptz default now());
create index if not exists idx_routine_runs_tenant on routine_runs(tenant_id);
create table if not exists teammates (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, bot_name text not null, role text, owner_user_id uuid references auth.users(id), wake_policy text default 'priority' check (wake_policy in ('priority','non_priority','manual')), config jsonb, created_at timestamptz default now());
create index if not exists idx_teammates_tenant on teammates(tenant_id);
create table if not exists group_rooms (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, name text not null, members jsonb default '[]', created_at timestamptz default now());
create index if not exists idx_group_rooms_tenant on group_rooms(tenant_id);
create table if not exists agent_messages (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, room_id uuid references group_rooms(id) on delete cascade, from_teammate uuid references teammates(id), to_teammate uuid references teammates(id), priority bool default false, body jsonb, read_at timestamptz, created_at timestamptz default now());
create index if not exists idx_agent_messages_tenant on agent_messages(tenant_id);
create table if not exists subagent_runs (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, task_id uuid references tasks(id) on delete cascade, kind text check (kind in ('executor','computerUse','knowledgeWork','watchVideo','videoReview','coding')), status text, input jsonb, result jsonb, tokens int, created_at timestamptz default now());
create index if not exists idx_subagent_runs_tenant on subagent_runs(tenant_id);
create table if not exists auto_review_rules (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid references auth.users(id), scope text, pattern text not null, decision text check (decision in ('allow','ask','block')), reason text, enabled bool default true, created_at timestamptz default now());
create index if not exists idx_auto_review_rules_tenant on auto_review_rules(tenant_id);
create table if not exists vault_items (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid references auth.users(id), kind text check (kind in ('login','card','secret','env')), label text, kms_ciphertext bytea, op_ref text, last_used_at timestamptz, created_at timestamptz default now());
create index if not exists idx_vault_items_tenant on vault_items(tenant_id);
create table if not exists canvas_pages (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, page_id uuid references pages(id) on delete set null, title text, html text, data_slots jsonb default '{}', routine_id uuid references routines(id), yjs_state bytea, created_at timestamptz default now());
create index if not exists idx_canvas_pages_tenant on canvas_pages(tenant_id);
create table if not exists phone_calls (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid references auth.users(id), to_number text, purpose text, status text, twilio_sid text, transcript jsonb, summary text, duration_s int, created_at timestamptz default now());
create index if not exists idx_phone_calls_tenant on phone_calls(tenant_id);
create table if not exists meetings (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid references auth.users(id), platform text check (platform in ('meet','zoom','teams')), join_url text, bot_id text, status text, transcript jsonb, summary text, created_at timestamptz default now());
create index if not exists idx_meetings_tenant on meetings(tenant_id);
create table if not exists voice_memos (id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id) on delete cascade, user_id uuid references auth.users(id), storage_path text, transcript text, actions jsonb, created_at timestamptz default now());
create index if not exists idx_voice_memos_tenant on voice_memos(tenant_id);

create index if not exists idx_agent_messages_inbox on agent_messages(to_teammate, priority, read_at);
create index if not exists idx_routine_runs_routine on routine_runs(routine_id, started_at desc);
create index if not exists idx_memories_hnsw on memories using hnsw (embedding vector_cosine_ops);
create index if not exists idx_memories_gin on memories using gin (tsv);
create index if not exists idx_approvals_state_exp on approvals(state, expires_at);

-- Stage 01 extras: uniqueness, default tenant, JWT helper, RLS, secret column grants, auth hook.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

-- Unique indexes run only after tenant_id / user_id exist on a pre-existing CRM profiles table.
create unique index if not exists idx_profiles_tenant_user on profiles(tenant_id, user_id);
create unique index if not exists idx_tenant_members_tenant_user on tenant_members(tenant_id, user_id);
create index if not exists idx_conversations_user on conversations(tenant_id, user_id, created_at desc);
create index if not exists idx_messages_conversation on messages(conversation_id, created_at);

insert into tenants (id, name, plan)
values ('7e0d4a11-0d01-4e0d-8ade-000000000001', 'Имоти Надежда', 'crm')
on conflict (id) do update set name = excluded.name;

-- Re-apply column upgrades if this file is run again after a partial apply.
alter table public.profiles add column if not exists tenant_id uuid references public.tenants(id) default '7e0d4a11-0d01-4e0d-8ade-000000000001';
alter table public.profiles add column if not exists user_id uuid;
alter table public.profiles add column if not exists dot_name text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists timezone text default 'Europe/Sofia';
alter table public.profiles add column if not exists boundaries jsonb default '[]'::jsonb;
alter table public.tasks add column if not exists tenant_id uuid references public.tenants(id) default '7e0d4a11-0d01-4e0d-8ade-000000000001';
alter table public.tasks add column if not exists user_id uuid;
alter table public.tasks add column if not exists workflow_id text;
alter table public.tasks add column if not exists parent_task_id uuid references public.tasks(id);
alter table public.tasks add column if not exists budget_tokens int;
update public.profiles set tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001' where tenant_id is null;
update public.tasks set tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001' where tenant_id is null;

create or replace function public.jwt_tenant_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claimed uuid;
  member uuid;
begin
  begin
    claimed := nullif((select auth.jwt() -> 'app_metadata' ->> 'tenant_id'), '')::uuid;
  exception when others then
    claimed := null;
  end;
  if claimed is not null and exists (
    select 1 from public.tenant_members
    where user_id = (select auth.uid()) and tenant_id = claimed
  ) then
    return claimed;
  end if;
  select tm.tenant_id into member
  from public.tenant_members tm
  where tm.user_id = (select auth.uid())
  order by case tm.role when 'owner' then 0 when 'admin' then 1 when 'member' then 2 else 3 end
  limit 1;
  return member;
end;
$$;

revoke all on function public.jwt_tenant_id() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.jwt_tenant_id() to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.jwt_tenant_id() to service_role;
  end if;
end $$;

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claims jsonb;
  uid uuid;
  tid uuid;
  staff boolean := false;
begin
  uid := nullif(event->>'user_id','')::uuid;
  claims := coalesce(event->'claims', '{}'::jsonb);
  if uid is null then
    return event;
  end if;
  select tm.tenant_id into tid
  from public.tenant_members tm
  where tm.user_id = uid
  order by case tm.role when 'owner' then 0 when 'admin' then 1 when 'member' then 2 else 3 end
  limit 1;
  if tid is null then
    if to_regclass('public.nd_staff') is not null then
      execute 'select exists(select 1 from public.nd_staff where user_id = $1)' into staff using uid;
    end if;
    if staff then
      tid := '7e0d4a11-0d01-4e0d-8ade-000000000001';
      insert into public.tenant_members (tenant_id, user_id, role)
      values (tid, uid, 'member')
      on conflict (tenant_id, user_id) do nothing;
      insert into public.profiles (tenant_id, user_id, timezone)
      values (tid, uid, 'Europe/Sofia')
      on conflict (tenant_id, user_id) do nothing;
    end if;
  end if;
  if tid is not null then
    claims := jsonb_set(
      claims,
      '{app_metadata}',
      coalesce(claims->'app_metadata', '{}'::jsonb) || jsonb_build_object('tenant_id', tid::text),
      true
    );
    event := jsonb_set(event, '{claims}', claims, true);
  end if;
  return event;
end;
$$;

revoke all on function public.custom_access_token_hook(jsonb) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
  end if;
  if exists (select 1 from pg_roles where rolname = 'postgres') then
    grant execute on function public.custom_access_token_hook(jsonb) to postgres;
  end if;
end $$;

create or replace function public.bootstrap_crm_user(p_user_id uuid, p_role text default 'member')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  tid uuid := '7e0d4a11-0d01-4e0d-8ade-000000000001';
  role text := case when p_role in ('owner','admin','member','viewer') then p_role else 'member' end;
begin
  insert into public.tenants (id, name, plan)
  values (tid, 'Имоти Надежда', 'crm')
  on conflict (id) do nothing;
  insert into public.tenant_members (tenant_id, user_id, role)
  values (tid, p_user_id, role)
  on conflict (tenant_id, user_id) do nothing;
  insert into public.profiles (tenant_id, user_id, timezone)
  values (tid, p_user_id, 'Europe/Sofia')
  on conflict (tenant_id, user_id) do nothing;
  return tid;
end;
$$;

create or replace function public.bootstrap_new_tenant(p_user_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  tid uuid;
begin
  insert into public.tenants (name, plan) values (coalesce(nullif(p_name,''), 'Нов tenant'), 'free')
  returning id into tid;
  insert into public.tenant_members (tenant_id, user_id, role) values (tid, p_user_id, 'owner');
  insert into public.profiles (tenant_id, user_id, timezone) values (tid, p_user_id, 'Europe/Sofia');
  return tid;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Live CRM users join «Имоти Надежда». Extra tenants are created with bootstrap_new_tenant.
  perform public.bootstrap_crm_user(new.id, 'member');
  return new;
end;
$$;

do $$
begin
  if to_regclass('auth.users') is not null then
    drop trigger if exists on_auth_user_created on auth.users;
    create trigger on_auth_user_created
      after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
exception when others then
  -- Older Postgres uses EXECUTE PROCEDURE; try that form if FUNCTION is rejected.
  begin
    if to_regclass('auth.users') is not null then
      drop trigger if exists on_auth_user_created on auth.users;
      create trigger on_auth_user_created
        after insert on auth.users
        for each row execute procedure public.handle_new_user();
    end if;
  exception when others then
    raise notice 'auth.users trigger skipped: %', sqlerrm;
  end;
end $$;

-- Backfill existing CRM staff into the default tenant when nd_staff is present.
do $$
begin
  if to_regclass('public.nd_staff') is not null then
    insert into public.tenant_members (tenant_id, user_id, role)
    select '7e0d4a11-0d01-4e0d-8ade-000000000001', s.user_id,
           case when s.role in ('admin','owner') then 'admin' else 'member' end
    from public.nd_staff s
    where s.user_id is not null
    on conflict (tenant_id, user_id) do nothing;
    insert into public.profiles (tenant_id, user_id, timezone)
    select '7e0d4a11-0d01-4e0d-8ade-000000000001', s.user_id, 'Europe/Sofia'
    from public.nd_staff s
    where s.user_id is not null
    on conflict (tenant_id, user_id) do nothing;
  end if;
end $$;

alter table public.tenants enable row level security;
alter table public.tenants force row level security;
drop policy if exists tenant_isolation_select on public.tenants;
drop policy if exists tenant_isolation_insert on public.tenants;
drop policy if exists tenant_isolation_update on public.tenants;
drop policy if exists tenant_isolation_delete on public.tenants;
create policy tenant_isolation_select on public.tenants
  for select to authenticated
  using (id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.tenants
  for update to authenticated
  using (id = (select public.jwt_tenant_id()))
  with check (id = (select public.jwt_tenant_id()));

alter table public.profiles enable row level security;
alter table public.profiles force row level security;
drop policy if exists tenant_isolation_select on public.profiles;
drop policy if exists tenant_isolation_insert on public.profiles;
drop policy if exists tenant_isolation_update on public.profiles;
drop policy if exists tenant_isolation_delete on public.profiles;
create policy tenant_isolation_select on public.profiles
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.profiles
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.profiles
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.profiles
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.tenant_members enable row level security;
alter table public.tenant_members force row level security;
drop policy if exists tenant_isolation_select on public.tenant_members;
drop policy if exists tenant_isolation_insert on public.tenant_members;
drop policy if exists tenant_isolation_update on public.tenant_members;
drop policy if exists tenant_isolation_delete on public.tenant_members;
create policy tenant_isolation_select on public.tenant_members
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.tenant_members
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.tenant_members
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.tenant_members
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.conversations enable row level security;
alter table public.conversations force row level security;
drop policy if exists tenant_isolation_select on public.conversations;
drop policy if exists tenant_isolation_insert on public.conversations;
drop policy if exists tenant_isolation_update on public.conversations;
drop policy if exists tenant_isolation_delete on public.conversations;
create policy tenant_isolation_select on public.conversations
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.conversations
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.conversations
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.conversations
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.messages enable row level security;
alter table public.messages force row level security;
drop policy if exists tenant_isolation_select on public.messages;
drop policy if exists tenant_isolation_insert on public.messages;
drop policy if exists tenant_isolation_update on public.messages;
drop policy if exists tenant_isolation_delete on public.messages;
create policy tenant_isolation_select on public.messages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.messages
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.messages
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.messages
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.memories enable row level security;
alter table public.memories force row level security;
drop policy if exists tenant_isolation_select on public.memories;
drop policy if exists tenant_isolation_insert on public.memories;
drop policy if exists tenant_isolation_update on public.memories;
drop policy if exists tenant_isolation_delete on public.memories;
create policy tenant_isolation_select on public.memories
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.memories
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.memories
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.memories
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.memory_links enable row level security;
alter table public.memory_links force row level security;
drop policy if exists tenant_isolation_select on public.memory_links;
drop policy if exists tenant_isolation_insert on public.memory_links;
drop policy if exists tenant_isolation_update on public.memory_links;
drop policy if exists tenant_isolation_delete on public.memory_links;
create policy tenant_isolation_select on public.memory_links
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.memory_links
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.memory_links
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.memory_links
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.tasks enable row level security;
alter table public.tasks force row level security;
drop policy if exists tenant_isolation_select on public.tasks;
drop policy if exists tenant_isolation_insert on public.tasks;
drop policy if exists tenant_isolation_update on public.tasks;
drop policy if exists tenant_isolation_delete on public.tasks;
create policy tenant_isolation_select on public.tasks
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.tasks
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.tasks
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.tasks
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.task_steps enable row level security;
alter table public.task_steps force row level security;
drop policy if exists tenant_isolation_select on public.task_steps;
drop policy if exists tenant_isolation_insert on public.task_steps;
drop policy if exists tenant_isolation_update on public.task_steps;
drop policy if exists tenant_isolation_delete on public.task_steps;
create policy tenant_isolation_select on public.task_steps
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.task_steps
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.task_steps
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.task_steps
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.approvals enable row level security;
alter table public.approvals force row level security;
drop policy if exists tenant_isolation_select on public.approvals;
drop policy if exists tenant_isolation_insert on public.approvals;
drop policy if exists tenant_isolation_update on public.approvals;
drop policy if exists tenant_isolation_delete on public.approvals;
create policy tenant_isolation_select on public.approvals
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.approvals
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.approvals
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.approvals
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.skills enable row level security;
alter table public.skills force row level security;
drop policy if exists tenant_isolation_select on public.skills;
drop policy if exists tenant_isolation_insert on public.skills;
drop policy if exists tenant_isolation_update on public.skills;
drop policy if exists tenant_isolation_delete on public.skills;
create policy tenant_isolation_select on public.skills
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.skills
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.skills
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.skills
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.skill_runs enable row level security;
alter table public.skill_runs force row level security;
drop policy if exists tenant_isolation_select on public.skill_runs;
drop policy if exists tenant_isolation_insert on public.skill_runs;
drop policy if exists tenant_isolation_update on public.skill_runs;
drop policy if exists tenant_isolation_delete on public.skill_runs;
create policy tenant_isolation_select on public.skill_runs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.skill_runs
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.skill_runs
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.skill_runs
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.tools enable row level security;
alter table public.tools force row level security;
drop policy if exists tenant_isolation_select on public.tools;
drop policy if exists tenant_isolation_insert on public.tools;
drop policy if exists tenant_isolation_update on public.tools;
drop policy if exists tenant_isolation_delete on public.tools;
create policy tenant_isolation_select on public.tools
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.tools
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.tools
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.tools
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.tool_calls enable row level security;
alter table public.tool_calls force row level security;
drop policy if exists tenant_isolation_select on public.tool_calls;
drop policy if exists tenant_isolation_insert on public.tool_calls;
drop policy if exists tenant_isolation_update on public.tool_calls;
drop policy if exists tenant_isolation_delete on public.tool_calls;
create policy tenant_isolation_select on public.tool_calls
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.tool_calls
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.tool_calls
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.tool_calls
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.connectors enable row level security;
alter table public.connectors force row level security;
drop policy if exists tenant_isolation_select on public.connectors;
drop policy if exists tenant_isolation_insert on public.connectors;
drop policy if exists tenant_isolation_update on public.connectors;
drop policy if exists tenant_isolation_delete on public.connectors;
create policy tenant_isolation_select on public.connectors
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.connectors
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.connectors
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.connectors
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.oauth_credentials enable row level security;
alter table public.oauth_credentials force row level security;
drop policy if exists tenant_isolation_select on public.oauth_credentials;
drop policy if exists tenant_isolation_insert on public.oauth_credentials;
drop policy if exists tenant_isolation_update on public.oauth_credentials;
drop policy if exists tenant_isolation_delete on public.oauth_credentials;
create policy tenant_isolation_select on public.oauth_credentials
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.oauth_credentials
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.oauth_credentials
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.oauth_credentials
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.sandboxes enable row level security;
alter table public.sandboxes force row level security;
drop policy if exists tenant_isolation_select on public.sandboxes;
drop policy if exists tenant_isolation_insert on public.sandboxes;
drop policy if exists tenant_isolation_update on public.sandboxes;
drop policy if exists tenant_isolation_delete on public.sandboxes;
create policy tenant_isolation_select on public.sandboxes
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.sandboxes
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.sandboxes
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.sandboxes
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.browser_sessions enable row level security;
alter table public.browser_sessions force row level security;
drop policy if exists tenant_isolation_select on public.browser_sessions;
drop policy if exists tenant_isolation_insert on public.browser_sessions;
drop policy if exists tenant_isolation_update on public.browser_sessions;
drop policy if exists tenant_isolation_delete on public.browser_sessions;
create policy tenant_isolation_select on public.browser_sessions
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.browser_sessions
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.browser_sessions
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.browser_sessions
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.files enable row level security;
alter table public.files force row level security;
drop policy if exists tenant_isolation_select on public.files;
drop policy if exists tenant_isolation_insert on public.files;
drop policy if exists tenant_isolation_update on public.files;
drop policy if exists tenant_isolation_delete on public.files;
create policy tenant_isolation_select on public.files
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.files
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.files
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.files
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.artifacts enable row level security;
alter table public.artifacts force row level security;
drop policy if exists tenant_isolation_select on public.artifacts;
drop policy if exists tenant_isolation_insert on public.artifacts;
drop policy if exists tenant_isolation_update on public.artifacts;
drop policy if exists tenant_isolation_delete on public.artifacts;
create policy tenant_isolation_select on public.artifacts
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.artifacts
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.artifacts
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.artifacts
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.pages enable row level security;
alter table public.pages force row level security;
drop policy if exists tenant_isolation_select on public.pages;
drop policy if exists tenant_isolation_insert on public.pages;
drop policy if exists tenant_isolation_update on public.pages;
drop policy if exists tenant_isolation_delete on public.pages;
create policy tenant_isolation_select on public.pages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.pages
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.pages
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.pages
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.watchers enable row level security;
alter table public.watchers force row level security;
drop policy if exists tenant_isolation_select on public.watchers;
drop policy if exists tenant_isolation_insert on public.watchers;
drop policy if exists tenant_isolation_update on public.watchers;
drop policy if exists tenant_isolation_delete on public.watchers;
create policy tenant_isolation_select on public.watchers
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.watchers
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.watchers
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.watchers
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.watcher_events enable row level security;
alter table public.watcher_events force row level security;
drop policy if exists tenant_isolation_select on public.watcher_events;
drop policy if exists tenant_isolation_insert on public.watcher_events;
drop policy if exists tenant_isolation_update on public.watcher_events;
drop policy if exists tenant_isolation_delete on public.watcher_events;
create policy tenant_isolation_select on public.watcher_events
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.watcher_events
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.watcher_events
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.watcher_events
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.notifications enable row level security;
alter table public.notifications force row level security;
drop policy if exists tenant_isolation_select on public.notifications;
drop policy if exists tenant_isolation_insert on public.notifications;
drop policy if exists tenant_isolation_update on public.notifications;
drop policy if exists tenant_isolation_delete on public.notifications;
create policy tenant_isolation_select on public.notifications
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.notifications
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.notifications
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.notifications
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.channels enable row level security;
alter table public.channels force row level security;
drop policy if exists tenant_isolation_select on public.channels;
drop policy if exists tenant_isolation_insert on public.channels;
drop policy if exists tenant_isolation_update on public.channels;
drop policy if exists tenant_isolation_delete on public.channels;
create policy tenant_isolation_select on public.channels
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.channels
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.channels
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.channels
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.routines enable row level security;
alter table public.routines force row level security;
drop policy if exists tenant_isolation_select on public.routines;
drop policy if exists tenant_isolation_insert on public.routines;
drop policy if exists tenant_isolation_update on public.routines;
drop policy if exists tenant_isolation_delete on public.routines;
create policy tenant_isolation_select on public.routines
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.routines
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.routines
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.routines
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.quotas enable row level security;
alter table public.quotas force row level security;
drop policy if exists tenant_isolation_select on public.quotas;
drop policy if exists tenant_isolation_insert on public.quotas;
drop policy if exists tenant_isolation_update on public.quotas;
drop policy if exists tenant_isolation_delete on public.quotas;
create policy tenant_isolation_select on public.quotas
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.quotas
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.quotas
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.quotas
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.usage_events enable row level security;
alter table public.usage_events force row level security;
drop policy if exists tenant_isolation_select on public.usage_events;
drop policy if exists tenant_isolation_insert on public.usage_events;
drop policy if exists tenant_isolation_update on public.usage_events;
drop policy if exists tenant_isolation_delete on public.usage_events;
create policy tenant_isolation_select on public.usage_events
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.usage_events
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.usage_events
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.usage_events
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.subscriptions enable row level security;
alter table public.subscriptions force row level security;
drop policy if exists tenant_isolation_select on public.subscriptions;
drop policy if exists tenant_isolation_insert on public.subscriptions;
drop policy if exists tenant_isolation_update on public.subscriptions;
drop policy if exists tenant_isolation_delete on public.subscriptions;
create policy tenant_isolation_select on public.subscriptions
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.subscriptions
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.subscriptions
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.subscriptions
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;
drop policy if exists tenant_isolation_select on public.audit_logs;
drop policy if exists tenant_isolation_insert on public.audit_logs;
drop policy if exists tenant_isolation_update on public.audit_logs;
drop policy if exists tenant_isolation_delete on public.audit_logs;
create policy tenant_isolation_select on public.audit_logs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.audit_logs
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.audit_logs
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.audit_logs
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.eval_runs enable row level security;
alter table public.eval_runs force row level security;
drop policy if exists tenant_isolation_select on public.eval_runs;
drop policy if exists tenant_isolation_insert on public.eval_runs;
drop policy if exists tenant_isolation_update on public.eval_runs;
drop policy if exists tenant_isolation_delete on public.eval_runs;
create policy tenant_isolation_select on public.eval_runs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.eval_runs
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.eval_runs
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.eval_runs
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.routine_runs enable row level security;
alter table public.routine_runs force row level security;
drop policy if exists tenant_isolation_select on public.routine_runs;
drop policy if exists tenant_isolation_insert on public.routine_runs;
drop policy if exists tenant_isolation_update on public.routine_runs;
drop policy if exists tenant_isolation_delete on public.routine_runs;
create policy tenant_isolation_select on public.routine_runs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.routine_runs
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.routine_runs
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.routine_runs
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.teammates enable row level security;
alter table public.teammates force row level security;
drop policy if exists tenant_isolation_select on public.teammates;
drop policy if exists tenant_isolation_insert on public.teammates;
drop policy if exists tenant_isolation_update on public.teammates;
drop policy if exists tenant_isolation_delete on public.teammates;
create policy tenant_isolation_select on public.teammates
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.teammates
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.teammates
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.teammates
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.group_rooms enable row level security;
alter table public.group_rooms force row level security;
drop policy if exists tenant_isolation_select on public.group_rooms;
drop policy if exists tenant_isolation_insert on public.group_rooms;
drop policy if exists tenant_isolation_update on public.group_rooms;
drop policy if exists tenant_isolation_delete on public.group_rooms;
create policy tenant_isolation_select on public.group_rooms
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.group_rooms
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.group_rooms
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.group_rooms
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.agent_messages enable row level security;
alter table public.agent_messages force row level security;
drop policy if exists tenant_isolation_select on public.agent_messages;
drop policy if exists tenant_isolation_insert on public.agent_messages;
drop policy if exists tenant_isolation_update on public.agent_messages;
drop policy if exists tenant_isolation_delete on public.agent_messages;
create policy tenant_isolation_select on public.agent_messages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.agent_messages
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.agent_messages
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.agent_messages
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.subagent_runs enable row level security;
alter table public.subagent_runs force row level security;
drop policy if exists tenant_isolation_select on public.subagent_runs;
drop policy if exists tenant_isolation_insert on public.subagent_runs;
drop policy if exists tenant_isolation_update on public.subagent_runs;
drop policy if exists tenant_isolation_delete on public.subagent_runs;
create policy tenant_isolation_select on public.subagent_runs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.subagent_runs
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.subagent_runs
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.subagent_runs
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.auto_review_rules enable row level security;
alter table public.auto_review_rules force row level security;
drop policy if exists tenant_isolation_select on public.auto_review_rules;
drop policy if exists tenant_isolation_insert on public.auto_review_rules;
drop policy if exists tenant_isolation_update on public.auto_review_rules;
drop policy if exists tenant_isolation_delete on public.auto_review_rules;
create policy tenant_isolation_select on public.auto_review_rules
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.auto_review_rules
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.auto_review_rules
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.auto_review_rules
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.vault_items enable row level security;
alter table public.vault_items force row level security;
drop policy if exists tenant_isolation_select on public.vault_items;
drop policy if exists tenant_isolation_insert on public.vault_items;
drop policy if exists tenant_isolation_update on public.vault_items;
drop policy if exists tenant_isolation_delete on public.vault_items;
create policy tenant_isolation_select on public.vault_items
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.vault_items
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.vault_items
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.vault_items
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.canvas_pages enable row level security;
alter table public.canvas_pages force row level security;
drop policy if exists tenant_isolation_select on public.canvas_pages;
drop policy if exists tenant_isolation_insert on public.canvas_pages;
drop policy if exists tenant_isolation_update on public.canvas_pages;
drop policy if exists tenant_isolation_delete on public.canvas_pages;
create policy tenant_isolation_select on public.canvas_pages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.canvas_pages
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.canvas_pages
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.canvas_pages
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.phone_calls enable row level security;
alter table public.phone_calls force row level security;
drop policy if exists tenant_isolation_select on public.phone_calls;
drop policy if exists tenant_isolation_insert on public.phone_calls;
drop policy if exists tenant_isolation_update on public.phone_calls;
drop policy if exists tenant_isolation_delete on public.phone_calls;
create policy tenant_isolation_select on public.phone_calls
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.phone_calls
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.phone_calls
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.phone_calls
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.meetings enable row level security;
alter table public.meetings force row level security;
drop policy if exists tenant_isolation_select on public.meetings;
drop policy if exists tenant_isolation_insert on public.meetings;
drop policy if exists tenant_isolation_update on public.meetings;
drop policy if exists tenant_isolation_delete on public.meetings;
create policy tenant_isolation_select on public.meetings
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.meetings
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.meetings
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.meetings
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

alter table public.voice_memos enable row level security;
alter table public.voice_memos force row level security;
drop policy if exists tenant_isolation_select on public.voice_memos;
drop policy if exists tenant_isolation_insert on public.voice_memos;
drop policy if exists tenant_isolation_update on public.voice_memos;
drop policy if exists tenant_isolation_delete on public.voice_memos;
create policy tenant_isolation_select on public.voice_memos
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_insert on public.voice_memos
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_update on public.voice_memos
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()))
  with check (tenant_id = (select public.jwt_tenant_id()));
create policy tenant_isolation_delete on public.voice_memos
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant usage on schema public to authenticated;
    grant select, insert, update, delete on public.tenants to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant usage on schema public to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
  end if;
end $$;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.tenant_members to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.memories to authenticated;
grant select, insert, update, delete on public.memory_links to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.task_steps to authenticated;
grant select, insert, update, delete on public.approvals to authenticated;
grant select, insert, update, delete on public.skills to authenticated;
grant select, insert, update, delete on public.skill_runs to authenticated;
grant select, insert, update, delete on public.tools to authenticated;
grant select, insert, update, delete on public.tool_calls to authenticated;
grant select, insert, update, delete on public.connectors to authenticated;
grant select, insert, update, delete on public.sandboxes to authenticated;
grant select, insert, update, delete on public.browser_sessions to authenticated;
grant select, insert, update, delete on public.files to authenticated;
grant select, insert, update, delete on public.artifacts to authenticated;
grant select, insert, update, delete on public.pages to authenticated;
grant select, insert, update, delete on public.watchers to authenticated;
grant select, insert, update, delete on public.watcher_events to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.channels to authenticated;
grant select, insert, update, delete on public.routines to authenticated;
grant select, insert, update, delete on public.quotas to authenticated;
grant select, insert, update, delete on public.usage_events to authenticated;
grant select, insert, update, delete on public.subscriptions to authenticated;
grant select, insert, update, delete on public.audit_logs to authenticated;
grant select, insert, update, delete on public.eval_runs to authenticated;
grant select, insert, update, delete on public.routine_runs to authenticated;
grant select, insert, update, delete on public.teammates to authenticated;
grant select, insert, update, delete on public.group_rooms to authenticated;
grant select, insert, update, delete on public.agent_messages to authenticated;
grant select, insert, update, delete on public.subagent_runs to authenticated;
grant select, insert, update, delete on public.auto_review_rules to authenticated;
grant select, insert, update, delete on public.canvas_pages to authenticated;
grant select, insert, update, delete on public.phone_calls to authenticated;
grant select, insert, update, delete on public.meetings to authenticated;
grant select, insert, update, delete on public.voice_memos to authenticated;

-- Secret material never leaves the server: authenticated clients cannot read ciphertext columns.
revoke all on public.vault_items from authenticated, anon;
grant select (id, tenant_id, user_id, kind, label, op_ref, last_used_at, created_at) on public.vault_items to authenticated;
grant insert (id, tenant_id, user_id, kind, label, op_ref, last_used_at, created_at) on public.vault_items to authenticated;
grant update (kind, label, op_ref, last_used_at) on public.vault_items to authenticated;
grant delete on public.vault_items to authenticated;
grant all on public.vault_items to service_role;

revoke all on public.oauth_credentials from authenticated, anon;
grant select (id, tenant_id, connector_id, user_id, kms_key_id, expires_at) on public.oauth_credentials to authenticated;
grant insert (id, tenant_id, connector_id, user_id, kms_key_id, expires_at) on public.oauth_credentials to authenticated;
grant update (kms_key_id, expires_at) on public.oauth_credentials to authenticated;
grant delete on public.oauth_credentials to authenticated;
grant all on public.oauth_credentials to service_role;

comment on column public.vault_items.kms_ciphertext is 'KMS ciphertext. Never grant SELECT to authenticated or anon; service role only.';
comment on column public.oauth_credentials.enc_access_token is 'Encrypted access token. Service role only.';
comment on column public.oauth_credentials.enc_refresh_token is 'Encrypted refresh token. Service role only.';
