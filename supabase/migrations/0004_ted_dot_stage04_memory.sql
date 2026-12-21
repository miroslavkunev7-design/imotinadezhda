-- Stage 04: additive Memory Engine columns, indexes, and hybrid RRF search.
-- Reuses public.memories and public.memory_links from Stage 01. Safe to apply twice.
-- Do not run from CI against production. Do not apply to live Supabase from this PR.

create extension if not exists vector;

alter table public.memories add column if not exists mem_key text;
alter table public.memories add column if not exists confidence real default 0.5;
alter table public.memories add column if not exists last_accessed_at timestamptz;
alter table public.memories add column if not exists access_count int default 0;
alter table public.memories add column if not exists expires_at timestamptz;
alter table public.memories add column if not exists updated_at timestamptz default now();
alter table public.memories add column if not exists embedding vector(1536);

create index if not exists idx_memories_hnsw on public.memories using hnsw (embedding vector_cosine_ops);
create index if not exists idx_memories_gin on public.memories using gin (tsv);
create index if not exists idx_memories_tenant_user on public.memories (tenant_id, user_id);
create index if not exists idx_memories_tenant_key on public.memories (tenant_id, mem_key);
create index if not exists idx_memory_links_from on public.memory_links (tenant_id, from_id);

create or replace function public.memory_hybrid_search(
  p_tenant_id uuid,
  p_user_id uuid,
  p_query text,
  p_embedding text,
  p_limit integer default 8
)
returns table (
  id uuid,
  tenant_id uuid,
  user_id uuid,
  kind text,
  content text,
  mem_key text,
  confidence real,
  importance real,
  source text,
  created_at timestamptz,
  last_accessed_at timestamptz,
  rrf_score real
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  q text := coalesce(nullif(trim(p_query), ''), '');
  lim integer := greatest(1, least(coalesce(p_limit, 8), 40));
  emb vector(1536);
  jwt_tid uuid;
  effective_user_id uuid;
  caller uuid;
begin
  jwt_tid := public.jwt_tenant_id();
  if p_tenant_id is null then
    return;
  end if;
  if jwt_tid is not null and jwt_tid <> p_tenant_id then
    return;
  end if;
  if jwt_tid is null and current_user not in ('postgres', 'supabase_admin', 'service_role') then
    return;
  end if;
  caller := auth.uid();
  if caller is not null then
    effective_user_id := caller;
    if p_user_id is not null and p_user_id <> effective_user_id then
      return;
    end if;
  else
    effective_user_id := p_user_id;
  end if;
  if p_embedding is not null and length(p_embedding) > 2 then
    begin
      emb := p_embedding::vector(1536);
    exception when others then
      emb := null;
    end;
  end if;

  return query
  with base as (
    select m.*
    from public.memories m
    where m.tenant_id = p_tenant_id
      and (effective_user_id is null or m.user_id is null or m.user_id = effective_user_id)
      and m.superseded_by is null
      and (m.expires_at is null or m.expires_at > now())
  ),
  vec as (
    select b.id, row_number() over (order by b.embedding <=> emb) as rank
    from base b
    where emb is not null and b.embedding is not null
    order by b.embedding <=> emb
    limit 40
  ),
  fts as (
    select b.id, row_number() over (
      order by ts_rank_cd(b.tsv, plainto_tsquery('simple', q)) desc
    ) as rank
    from base b
    where q <> '' and b.tsv @@ plainto_tsquery('simple', q)
    limit 40
  ),
  fused as (
    select coalesce(v.id, f.id) as id,
      (coalesce(1.0 / (60 + v.rank), 0) + coalesce(1.0 / (60 + f.rank), 0))::real as rrf_score
    from vec v
    full outer join fts f on f.id = v.id
  )
  select b.id, b.tenant_id, b.user_id, b.kind, b.content, b.mem_key, b.confidence, b.importance,
         b.source, b.created_at, b.last_accessed_at, f.rrf_score
  from fused f
  join base b on b.id = f.id
  order by f.rrf_score desc, b.created_at desc
  limit lim;
end;
$$;

revoke all on function public.memory_hybrid_search(uuid, uuid, text, text, integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.memory_hybrid_search(uuid, uuid, text, text, integer) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.memory_hybrid_search(uuid, uuid, text, text, integer) to service_role;
  end if;
end $$;
