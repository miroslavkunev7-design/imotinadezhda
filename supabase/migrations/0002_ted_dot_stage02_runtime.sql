-- Stage 02: idempotency on existing tasks / task_steps / approvals.
-- Does not create duplicate tables. Safe to apply twice. Do not run from CI against production.

alter table public.task_steps add column if not exists idempotency_key text;
alter table public.approvals add column if not exists idempotency_key text;
alter table public.approvals add column if not exists created_at timestamptz default now();
alter table public.tasks add column if not exists checkpoint jsonb;

create unique index if not exists idx_task_steps_idem
  on public.task_steps (tenant_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists idx_approvals_idem
  on public.approvals (tenant_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_tasks_workflow on public.tasks (workflow_id);
create index if not exists idx_approvals_task on public.approvals (task_id, state);
