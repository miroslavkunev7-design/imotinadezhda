-- Stage 13: collaborative pages, live canvases, routine data slots, rich in-chat cards, order approvals.
-- Reuses public.pages / public.canvas_pages from 0001.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.pages add column if not exists user_id uuid;
alter table public.pages add column if not exists kind text default 'doc';
alter table public.pages add column if not exists markdown text;
alter table public.pages add column if not exists blocks jsonb default '[]'::jsonb;
alter table public.pages add column if not exists yjs_state bytea;
alter table public.pages add column if not exists version int default 1;
alter table public.pages add column if not exists created_at timestamptz default now();
alter table public.pages add column if not exists updated_at timestamptz default now();

alter table public.canvas_pages add column if not exists user_id uuid;
alter table public.canvas_pages add column if not exists sandbox boolean default true;
alter table public.canvas_pages add column if not exists updated_at timestamptz default now();

create table if not exists public.page_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  page_id uuid not null references public.pages(id) on delete cascade,
  version int not null,
  markdown text,
  blocks jsonb,
  yjs_state bytea,
  label text,
  created_at timestamptz default now()
);

create table if not exists public.page_comments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  page_id uuid not null references public.pages(id) on delete cascade,
  block_id text,
  body text not null,
  mentions jsonb default '[]'::jsonb,
  created_at timestamptz default now()
);

create table if not exists public.page_shares (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  page_id uuid not null references public.pages(id) on delete cascade,
  grantee_user_id uuid not null,
  role text not null default 'view',
  created_at timestamptz default now()
);

create table if not exists public.page_updates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  page_id uuid not null references public.pages(id) on delete cascade,
  clock int,
  payload jsonb not null,
  created_at timestamptz default now()
);

create table if not exists public.page_slots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  page_id uuid references public.pages(id) on delete cascade,
  canvas_id uuid references public.canvas_pages(id) on delete cascade,
  slot_key text not null,
  slot_value jsonb,
  routine_id uuid,
  updated_at timestamptz default now()
);

create table if not exists public.chat_cards (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  fenced text,
  selected_id text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.card_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  card_id uuid references public.chat_cards(id) on delete set null,
  kind text,
  offer_id text,
  amount numeric(12,2),
  currency text,
  status text default 'pending',
  approval_id uuid,
  args_hash text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_pages_tenant_user on public.pages (tenant_id, user_id, updated_at desc);
create index if not exists idx_canvas_pages_tenant_user on public.canvas_pages (tenant_id, user_id, updated_at desc);
create index if not exists idx_page_versions_page on public.page_versions (tenant_id, page_id, version desc);
create index if not exists idx_page_comments_page on public.page_comments (tenant_id, page_id, created_at);
create unique index if not exists idx_page_shares_unique on public.page_shares (tenant_id, page_id, grantee_user_id);
create index if not exists idx_page_updates_page on public.page_updates (tenant_id, page_id, created_at);
create unique index if not exists idx_page_slots_key on public.page_slots (tenant_id, coalesce(canvas_id, page_id), slot_key);
create index if not exists idx_chat_cards_tenant_user on public.chat_cards (tenant_id, user_id, created_at desc);
create index if not exists idx_card_orders_tenant_user on public.card_orders (tenant_id, user_id, created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'page_shares_role_chk') then
    alter table public.page_shares add constraint page_shares_role_chk
      check (role in ('view','comment','edit'));
  end if;
end $$;

alter table public.pages enable row level security;
alter table public.pages force row level security;
alter table public.canvas_pages enable row level security;
alter table public.canvas_pages force row level security;
alter table public.page_versions enable row level security;
alter table public.page_versions force row level security;
alter table public.page_comments enable row level security;
alter table public.page_comments force row level security;
alter table public.page_shares enable row level security;
alter table public.page_shares force row level security;
alter table public.page_updates enable row level security;
alter table public.page_updates force row level security;
alter table public.page_slots enable row level security;
alter table public.page_slots force row level security;
alter table public.chat_cards enable row level security;
alter table public.chat_cards force row level security;
alter table public.card_orders enable row level security;
alter table public.card_orders force row level security;

drop policy if exists tenant_isolation_select on public.pages;
drop policy if exists tenant_isolation_insert on public.pages;
drop policy if exists tenant_isolation_update on public.pages;
drop policy if exists tenant_isolation_delete on public.pages;
drop policy if exists page_user_select on public.pages;
create policy page_user_select on public.pages
  for select to authenticated
  using (
    tenant_id = (select public.jwt_tenant_id())
    and (
      user_id = (select auth.uid())
      or owner_id = (select auth.uid())
      or exists (
        select 1 from public.page_shares s
        where s.page_id = pages.id
          and s.tenant_id = pages.tenant_id
          and s.grantee_user_id = (select auth.uid())
      )
    )
  );

drop policy if exists tenant_isolation_select on public.canvas_pages;
drop policy if exists tenant_isolation_insert on public.canvas_pages;
drop policy if exists tenant_isolation_update on public.canvas_pages;
drop policy if exists tenant_isolation_delete on public.canvas_pages;
drop policy if exists canvas_page_user_select on public.canvas_pages;
create policy canvas_page_user_select on public.canvas_pages
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists page_version_user_select on public.page_versions;
create policy page_version_user_select on public.page_versions
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists page_comment_user_select on public.page_comments;
create policy page_comment_user_select on public.page_comments
  for select to authenticated
  using (
    tenant_id = (select public.jwt_tenant_id())
    and exists (
      select 1 from public.pages p
      where p.id = page_comments.page_id
        and p.tenant_id = page_comments.tenant_id
        and (
          p.user_id = (select auth.uid())
          or p.owner_id = (select auth.uid())
          or exists (
            select 1 from public.page_shares s
            where s.page_id = p.id
              and s.tenant_id = p.tenant_id
              and s.grantee_user_id = (select auth.uid())
          )
        )
    )
  );

drop policy if exists page_share_user_select on public.page_shares;
create policy page_share_user_select on public.page_shares
  for select to authenticated
  using (
    tenant_id = (select public.jwt_tenant_id())
    and (user_id = (select auth.uid()) or grantee_user_id = (select auth.uid()))
  );

drop policy if exists page_update_user_select on public.page_updates;
create policy page_update_user_select on public.page_updates
  for select to authenticated
  using (
    tenant_id = (select public.jwt_tenant_id())
    and exists (
      select 1 from public.pages p
      where p.id = page_updates.page_id
        and p.tenant_id = page_updates.tenant_id
        and (
          p.user_id = (select auth.uid())
          or p.owner_id = (select auth.uid())
          or exists (
            select 1 from public.page_shares s
            where s.page_id = p.id
              and s.tenant_id = p.tenant_id
              and s.grantee_user_id = (select auth.uid())
          )
        )
    )
  );

drop policy if exists page_slot_user_select on public.page_slots;
create policy page_slot_user_select on public.page_slots
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists chat_card_user_select on public.chat_cards;
create policy chat_card_user_select on public.chat_cards
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists card_order_user_select on public.card_orders;
create policy card_order_user_select on public.card_orders
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.pages from public;
revoke all on public.canvas_pages from public;
revoke all on public.page_versions from public;
revoke all on public.page_comments from public;
revoke all on public.page_shares from public;
revoke all on public.page_updates from public;
revoke all on public.page_slots from public;
revoke all on public.chat_cards from public;
revoke all on public.card_orders from public;

revoke all on public.pages from authenticated, anon;
grant select (id, tenant_id, user_id, owner_id, title, kind, markdown, blocks, version, share, created_at, updated_at)
  on public.pages to authenticated;
grant all on public.pages to service_role;

revoke all on public.canvas_pages from authenticated, anon;
grant select (id, tenant_id, user_id, page_id, title, html, data_slots, routine_id, sandbox, created_at, updated_at)
  on public.canvas_pages to authenticated;
grant all on public.canvas_pages to service_role;

revoke all on public.page_versions from authenticated, anon;
grant select (id, tenant_id, user_id, page_id, version, markdown, blocks, label, created_at)
  on public.page_versions to authenticated;
grant all on public.page_versions to service_role;

revoke all on public.page_comments from authenticated, anon;
grant select (id, tenant_id, user_id, page_id, block_id, body, mentions, created_at)
  on public.page_comments to authenticated;
grant all on public.page_comments to service_role;

revoke all on public.page_shares from authenticated, anon;
grant select (id, tenant_id, user_id, page_id, grantee_user_id, role, created_at)
  on public.page_shares to authenticated;
grant all on public.page_shares to service_role;

revoke all on public.page_updates from authenticated, anon;
grant select (id, tenant_id, user_id, page_id, clock, created_at)
  on public.page_updates to authenticated;
grant all on public.page_updates to service_role;

revoke all on public.page_slots from authenticated, anon;
grant select (id, tenant_id, user_id, page_id, canvas_id, slot_key, slot_value, routine_id, updated_at)
  on public.page_slots to authenticated;
grant all on public.page_slots to service_role;

revoke all on public.chat_cards from authenticated, anon;
grant select (id, tenant_id, user_id, kind, payload, selected_id, created_at, updated_at)
  on public.chat_cards to authenticated;
grant all on public.chat_cards to service_role;

revoke all on public.card_orders from authenticated, anon;
grant select (id, tenant_id, user_id, card_id, kind, offer_id, amount, currency, status, approval_id, created_at, updated_at)
  on public.card_orders to authenticated;
grant all on public.card_orders to service_role;

comment on column public.pages.yjs_state is 'CRDT document state. Service role only.';
comment on column public.pages.ydoc is 'Legacy Yjs bytes. Service role only.';
comment on column public.canvas_pages.yjs_state is 'Live canvas CRDT state. Service role only.';
comment on column public.page_versions.yjs_state is 'Snapshot CRDT state. Service role only.';
comment on column public.page_updates.payload is 'CRDT update payload. Service role only.';
comment on column public.chat_cards.fenced is 'Untrusted provider content, fenced for prompts. Service role only.';
comment on table public.card_orders is 'Purchase/booking/payment orders; writes require a consumed approval.';
