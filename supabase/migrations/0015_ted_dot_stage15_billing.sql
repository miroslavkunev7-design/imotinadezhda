-- Only the trusted backend can grant entitlements. Legacy subscriptions and
-- quotas have client write policies in 0001 and are NOT a source of authority.
begin;
create table if not exists public.tenant_subscriptions (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  customer_id text unique not null,
  subscription_id text unique,
  plan text not null default 'free' check (plan in ('free','pro','team')),
  status text not null default 'pending',
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists public.billing_receipts (
  event_id text primary key,
  tenant_id uuid not null references public.tenant_subscriptions(tenant_id) on delete cascade,
  received_at timestamptz not null default now()
);
create table if not exists public.tenant_quotas (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period_start date not null,
  kind text not null check (kind in ('llm','cloud','voice','video')),
  units bigint not null default 0 check (units >= 0),
  soft_limit bigint not null check (soft_limit >= 0),
  hard_limit bigint not null check (hard_limit >= soft_limit),
  primary key (tenant_id,period_start,kind)
);
create table if not exists public.telegram_inbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  bot_id text not null, chat_id text not null, update_id bigint not null,
  message text not null check (length(message) between 1 and 4096),
  state text not null default 'pending' check(state in ('pending','sending','sent','uncertain','dismissed')),
  received_at timestamptz not null default now(),
  unique (tenant_id,user_id,bot_id,update_id)
);
create index if not exists telegram_pending_idx on public.telegram_inbox(tenant_id,user_id,state,received_at);
alter table public.usage_events add column if not exists billing_units bigint;
alter table public.usage_events add column if not exists billing_pending boolean not null default false;
create index if not exists usage_events_month_idx on public.usage_events(tenant_id, created_at);
-- Protect the metering ledger from client-authored usage. Server writers use service_role.
revoke insert, update, delete, truncate on public.usage_events from public, anon, authenticated;
grant select,insert,update on public.usage_events to service_role;
grant select on public.tenant_members to service_role;
do $$
declare t text;
begin
  foreach t in array array['tenant_subscriptions','tenant_quotas','billing_receipts','telegram_inbox'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('alter table public.%I force row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select,insert,update on public.%I to service_role',t);
  end loop;
end $$;

-- Snapshot fetched from Stripe after verification. A concurrent change forces
-- a fresh provider read on retry, even for an old or unordered delivery.
create or replace function public.ted_apply_plan(p_customer text,p_revision bigint,p_event text,
  p_subscription text,p_status text,p_plan text) returns text
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare sub public.tenant_subscriptions;
begin
  select * into strict sub from public.tenant_subscriptions where customer_id=p_customer for update;
  if exists(select 1 from public.billing_receipts where event_id=p_event) then return 'duplicate'; end if;
  if sub.revision <> p_revision then return 'retry'; end if;
  insert into public.billing_receipts(event_id,tenant_id) values(p_event,sub.tenant_id);
  update public.tenant_subscriptions
  set subscription_id=p_subscription, status=p_status,
      plan=case when p_status in ('active','trialing') then p_plan else 'free' end,
      revision=revision+1,updated_at=now()
  where tenant_id=sub.tenant_id;
  return 'applied';
end $$;

-- One atomic monthly hold per invocation. Never refund on timeout, as an
-- upstream provider may already have incurred costs. Only trusted code settles.
create or replace function public.ted_reserve(p_tenant uuid,p_user uuid,p_kind text,
  p_units bigint,p_limits jsonb,p_cost numeric) returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  month_start date := date_trunc('month',now() at time zone 'UTC')::date;
  tier text; lim jsonb; soft bigint; hard bigint; total bigint; eid uuid;
begin
  if p_units is null or p_units<1 or p_cost<0 or not exists(
    select 1 from public.tenant_members where tenant_id=p_tenant and user_id=p_user
  ) then raise exception 'invalid_meter_context'; end if;
  select plan into tier from public.tenant_subscriptions where tenant_id=p_tenant for share;
  lim := p_limits -> coalesce(tier,'free') -> p_kind;
  soft := (lim->>0)::bigint; hard := (lim->>1)::bigint;
  if hard is null or soft is null or soft<0 or hard<soft then raise exception 'limits_unavailable'; end if;
  insert into public.tenant_quotas(tenant_id,period_start,kind,soft_limit,hard_limit)
    values(p_tenant,month_start,p_kind,soft,hard)
    on conflict (tenant_id,period_start,kind) do update
      set soft_limit=excluded.soft_limit,hard_limit=excluded.hard_limit;
  -- The upsert above holds the monthly row lock. Sandbox and HTTP can both
  -- enter in the same active UTC minute without charging twice.
  if p_kind='cloud' then
    select id into eid from public.usage_events where tenant_id=p_tenant and user_id=p_user
      and kind='cloud' and billing_units is not null
      and created_at >= date_trunc('minute',now()) and created_at < date_trunc('minute',now()) + interval '1 minute'
      limit 1;
    if found then
      select units into total from public.tenant_quotas
        where tenant_id=p_tenant and kind=p_kind and period_start=month_start;
      if total>hard then return jsonb_build_object('ok',false,'error','quota_exceeded'); end if;
      return jsonb_build_object('ok',true,'id',eid,'soft',total>=soft,'units',total);
    end if;
  end if;
  update public.tenant_quotas set units=units+p_units
    where tenant_id=p_tenant and kind=p_kind and period_start=month_start and units<=hard-p_units
    returning units into total;
  if not found then return jsonb_build_object('ok',false,'error','quota_exceeded'); end if;
  insert into public.usage_events(tenant_id,user_id,kind,billing_units,billing_pending,cost_usd)
    values(p_tenant,p_user,p_kind,p_units,p_kind='llm',p_cost) returning id into eid;
  return jsonb_build_object('ok',true,'id',eid,'soft',total>=soft,'units',total);
end $$;

create or replace function public.ted_settle(p_tenant uuid,p_user uuid,p_id uuid,p_in int,p_out int,
  p_cost numeric,p_provider text,p_model text,p_latency int,p_class text,p_reason text) returns boolean
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare e public.usage_events;
begin
  if p_in<0 or p_out<0 or p_cost<0 or p_in is null or p_out is null then raise exception 'invalid_usage'; end if;
  select * into e from public.usage_events where id=p_id and tenant_id=p_tenant and user_id=p_user
    and kind='llm' and billing_pending for update;
  if not found then return false; end if;
  -- If an upstream tokenizer exceeded the forecast, record the full cost and block further work.
  update public.tenant_quotas set units=units-e.billing_units+p_in+p_out
    where tenant_id=p_tenant and kind='llm' and period_start=date_trunc('month',e.created_at at time zone 'UTC')::date;
  if not found then raise exception 'missing_reservation'; end if;
  update public.usage_events set billing_pending=false,billing_units=p_in::bigint+p_out,
    tokens_in=p_in,tokens_out=p_out,prompt_tokens=p_in,completion_tokens=p_out,cost_usd=p_cost,
    provider=p_provider,model=p_model,latency_ms=p_latency,task_class=p_class,failover_reason=p_reason
    where id=p_id;
  return true;
end $$;

create or replace function public.ted_usage(p_tenant uuid,p_user uuid) returns jsonb
language sql stable security invoker set search_path = pg_catalog, public as $$
  with period as (select date_trunc('month',now() at time zone 'UTC')::date m),
  daily as (
    select (created_at at time zone 'UTC')::date as day,user_id,kind,
      coalesce(sum(cost_usd),0) as cost_usd,count(*) filter(where cost_usd is null) as unpriced,
      count(*) filter(where billing_pending) as pending
    from public.usage_events,period
    where tenant_id=p_tenant and (p_user is null or user_id=p_user)
      and created_at >= (period.m::timestamp at time zone 'UTC') and created_at<=now()
    group by 1,2,3
  )
  select jsonb_build_object('period',period.m,
    'plan',coalesce((select plan from public.tenant_subscriptions where tenant_id=p_tenant),'free'),
    'used',coalesce((select jsonb_object_agg(kind,units) from public.tenant_quotas
      where tenant_id=p_tenant and period_start=period.m),'{}'::jsonb),
    'daily',coalesce((select jsonb_agg(daily order by day desc,user_id,kind) from daily),'[]'::jsonb))
  from period
$$;
revoke all on function public.ted_apply_plan(text,bigint,text,text,text,text),
  public.ted_reserve(uuid,uuid,text,bigint,jsonb,numeric),
  public.ted_settle(uuid,uuid,uuid,int,int,numeric,text,text,int,text,text),
  public.ted_usage(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ted_apply_plan(text,bigint,text,text,text,text),
  public.ted_reserve(uuid,uuid,text,bigint,jsonb,numeric),
  public.ted_settle(uuid,uuid,uuid,int,int,numeric,text,text,int,text,text),
  public.ted_usage(uuid,uuid) to service_role;
commit;
