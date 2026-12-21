-- Stage 06: additive Safety / Auto-Review / Vault columns, indexes, and tighter RLS.
-- Reuses auto_review_rules, approvals, audit_logs, vault_items from 0001. Safe to apply twice.
-- Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.auto_review_rules add column if not exists kind text;
alter table public.auto_review_rules add column if not exists updated_at timestamptz default now();

alter table public.audit_logs add column if not exists user_id uuid;
alter table public.audit_logs add column if not exists decision text;
alter table public.audit_logs add column if not exists payload jsonb;

alter table public.vault_items add column if not exists enc_dek bytea;
alter table public.vault_items add column if not exists kms_key_id text;
alter table public.vault_items add column if not exists meta jsonb default '{}'::jsonb;
alter table public.vault_items add column if not exists updated_at timestamptz default now();

alter table public.approvals add column if not exists user_id uuid;
alter table public.approvals add column if not exists consumed bool default false;

create index if not exists idx_auto_review_rules_tenant_user on public.auto_review_rules (tenant_id, user_id);
create index if not exists idx_audit_logs_tenant_user on public.audit_logs (tenant_id, user_id, created_at desc);
create index if not exists idx_vault_items_tenant_user on public.vault_items (tenant_id, user_id);
create index if not exists idx_approvals_tenant_user on public.approvals (tenant_id, user_id, state);

-- Rules are per tenant and bound to auth.uid(); tenant-wide rows (user_id is null) stay readable.
drop policy if exists tenant_isolation_select on public.auto_review_rules;
drop policy if exists tenant_isolation_insert on public.auto_review_rules;
drop policy if exists tenant_isolation_update on public.auto_review_rules;
drop policy if exists tenant_isolation_delete on public.auto_review_rules;
drop policy if exists rules_user_select on public.auto_review_rules;
drop policy if exists rules_user_insert on public.auto_review_rules;
drop policy if exists rules_user_update on public.auto_review_rules;
drop policy if exists rules_user_delete on public.auto_review_rules;

create policy rules_user_select on public.auto_review_rules
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and (user_id is null or user_id = (select auth.uid())));
create policy rules_user_insert on public.auto_review_rules
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy rules_user_update on public.auto_review_rules
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()))
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy rules_user_delete on public.auto_review_rules
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

drop policy if exists tenant_isolation_select on public.vault_items;
drop policy if exists tenant_isolation_insert on public.vault_items;
drop policy if exists tenant_isolation_update on public.vault_items;
drop policy if exists tenant_isolation_delete on public.vault_items;
drop policy if exists vault_user_select on public.vault_items;
drop policy if exists vault_user_insert on public.vault_items;
drop policy if exists vault_user_update on public.vault_items;
drop policy if exists vault_user_delete on public.vault_items;

create policy vault_user_select on public.vault_items
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy vault_user_insert on public.vault_items
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy vault_user_update on public.vault_items
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()))
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy vault_user_delete on public.vault_items
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

revoke all on public.vault_items from authenticated, anon;
grant select (id, tenant_id, user_id, kind, label, op_ref, last_used_at, created_at, kms_key_id, meta, updated_at) on public.vault_items to authenticated;
grant insert (id, tenant_id, user_id, kind, label, op_ref, last_used_at, created_at, kms_key_id, meta) on public.vault_items to authenticated;
grant update (kind, label, op_ref, last_used_at, kms_key_id, meta, updated_at) on public.vault_items to authenticated;
grant delete on public.vault_items to authenticated;
grant all on public.vault_items to service_role;

drop policy if exists tenant_isolation_select on public.audit_logs;
drop policy if exists tenant_isolation_insert on public.audit_logs;
drop policy if exists tenant_isolation_update on public.audit_logs;
drop policy if exists tenant_isolation_delete on public.audit_logs;
drop policy if exists audit_user_select on public.audit_logs;
drop policy if exists audit_user_insert on public.audit_logs;

create policy audit_user_select on public.audit_logs
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and (user_id is null or user_id = (select auth.uid()) or actor = (select auth.uid())));
create policy audit_user_insert on public.audit_logs
  for insert to authenticated
  with check (
    tenant_id = (select public.jwt_tenant_id())
    and (user_id is null or user_id = (select auth.uid()))
    and (actor is null or actor = (select auth.uid()))
  );

revoke update, delete on public.audit_logs from authenticated, anon;

drop policy if exists tenant_isolation_select on public.approvals;
drop policy if exists tenant_isolation_insert on public.approvals;
drop policy if exists tenant_isolation_update on public.approvals;
drop policy if exists tenant_isolation_delete on public.approvals;
drop policy if exists approvals_user_select on public.approvals;
drop policy if exists approvals_user_insert on public.approvals;
drop policy if exists approvals_user_update on public.approvals;
drop policy if exists approvals_user_delete on public.approvals;

create policy approvals_user_select on public.approvals
  for select to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and (user_id is null or user_id = (select auth.uid())));
create policy approvals_user_insert on public.approvals
  for insert to authenticated
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy approvals_user_update on public.approvals
  for update to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()))
  with check (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));
create policy approvals_user_delete on public.approvals
  for delete to authenticated
  using (tenant_id = (select public.jwt_tenant_id()) and user_id = (select auth.uid()));

comment on column public.vault_items.enc_dek is 'Wrapped data-encryption key. Never grant SELECT to authenticated or anon.';
comment on column public.vault_items.kms_ciphertext is 'KMS/AES-GCM ciphertext. Never grant SELECT to authenticated or anon; service role only.';
