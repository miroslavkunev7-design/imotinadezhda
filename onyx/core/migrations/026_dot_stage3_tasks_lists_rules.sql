-- Onyx 7.3 DOT Stage 3: independent recurring tasks, lists, instructions and rules per Dot.
-- Safe to apply more than once. Every row is scoped by tenant_id + dot_id.

CREATE TABLE IF NOT EXISTS dot_recurring_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    criteria TEXT NOT NULL,
    schedule_type TEXT NOT NULL CHECK (schedule_type IN ('daily', 'weekly', 'interval', 'cron')),
    schedule_expr TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'Europe/Sofia',
    enabled BOOLEAN NOT NULL DEFAULT true,
    next_run_at TIMESTAMPTZ,
    last_run_at TIMESTAMPTZ,
    last_status TEXT,
    last_summary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_recurring_tasks_dot_idx ON dot_recurring_tasks (tenant_id, dot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS dot_recurring_tasks_due_idx ON dot_recurring_tasks (next_run_at) WHERE enabled = true;

CREATE TABLE IF NOT EXISTS dot_task_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES dot_recurring_tasks(id) ON DELETE CASCADE,
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'skipped')),
    criteria_snapshot TEXT NOT NULL,
    result_text TEXT,
    criteria_met JSONB,
    error TEXT
);
CREATE INDEX IF NOT EXISTS dot_task_runs_task_idx ON dot_task_runs (task_id, started_at DESC);
CREATE INDEX IF NOT EXISTS dot_task_runs_dot_idx ON dot_task_runs (dot_id, started_at DESC);
CREATE INDEX IF NOT EXISTS dot_task_runs_open_idx ON dot_task_runs (task_id) WHERE status = 'running';

CREATE TABLE IF NOT EXISTS dot_lists (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_lists_dot_idx ON dot_lists (tenant_id, dot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS dot_list_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    list_id UUID NOT NULL REFERENCES dot_lists(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    checked BOOLEAN NOT NULL DEFAULT false,
    priority INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    due_date TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_list_items_list_idx ON dot_list_items (list_id, checked, priority DESC, created_at);

CREATE TABLE IF NOT EXISTS dot_instructions (
    dot_id UUID PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    instructions_text TEXT NOT NULL DEFAULT '',
    tone TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'bg',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dot_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    rule_text TEXT NOT NULL,
    rule_type TEXT NOT NULL CHECK (rule_type IN ('always', 'never', 'condition')),
    priority INTEGER NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_rules_dot_idx ON dot_rules (tenant_id, dot_id, enabled, priority DESC);
