-- Stage 03: additive cost-tracking columns on existing public.usage_events.
-- Safe to apply twice. ADD COLUMN IF NOT EXISTS only. Do not run from CI against production.
-- Reuses public.usage_events from Stage 01. No duplicate usage table.

alter table public.usage_events add column if not exists prompt_tokens int;
alter table public.usage_events add column if not exists completion_tokens int;
alter table public.usage_events add column if not exists latency_ms int;
alter table public.usage_events add column if not exists provider text;
alter table public.usage_events add column if not exists task_class text;
alter table public.usage_events add column if not exists failover_reason text;
