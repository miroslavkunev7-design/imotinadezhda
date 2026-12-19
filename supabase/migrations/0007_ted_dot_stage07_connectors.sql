-- Stage 07: additive core-connector metadata. Reuses oauth_credentials from 0001/0005.
-- Safe to apply twice. Do not run from CI against production. Do not apply to live Supabase from this PR.

alter table public.oauth_credentials add column if not exists scopes text;
alter table public.oauth_credentials add column if not exists refresh_lock_until timestamptz;
alter table public.oauth_credentials add column if not exists updated_at timestamptz default now();

alter table public.connectors add column if not exists is_core bool default false;

create index if not exists idx_oauth_credentials_tenant_user_provider
  on public.oauth_credentials (tenant_id, user_id, provider);

create unique index if not exists uq_oauth_credentials_tenant_user_provider
  on public.oauth_credentials (tenant_id, user_id, provider);

create table if not exists public.oauth_consumed_nonces (
  nonce text primary key,
  exp timestamptz not null
);
revoke all on public.oauth_consumed_nonces from authenticated, anon;
grant all on public.oauth_consumed_nonces to service_role;

-- Encrypted token columns stay unreadable to authenticated / anon.
revoke all on public.oauth_credentials from authenticated, anon;
grant select (id, tenant_id, connector_id, user_id, kms_key_id, expires_at, created_at, provider, scopes, updated_at)
  on public.oauth_credentials to authenticated;
grant insert (id, tenant_id, connector_id, user_id, kms_key_id, expires_at, provider, scopes)
  on public.oauth_credentials to authenticated;
grant update (kms_key_id, expires_at, provider, scopes, updated_at)
  on public.oauth_credentials to authenticated;
grant delete on public.oauth_credentials to authenticated;
grant all on public.oauth_credentials to service_role;

comment on column public.oauth_credentials.enc_access_token is 'Encrypted access token. Never grant SELECT to authenticated or anon.';
comment on column public.oauth_credentials.enc_refresh_token is 'Encrypted refresh token. Never grant SELECT to authenticated or anon.';
comment on column public.oauth_credentials.refresh_lock_until is 'Single-flight refresh lock expiry. Service role updates this during token refresh.';

revoke truncate, trigger, references on public.audit_logs from authenticated, anon;
