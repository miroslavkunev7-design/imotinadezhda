-- Onyx 7.3 Stage 5 automations. Safe to apply more than once.
-- Filename stays 003_automations.sql. Stage 4 remains 002_tool_audit.sql.

CREATE TABLE IF NOT EXISTS automations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('cron', 'interval', 'webhook', 'file_watch')),
    trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    prompt_template TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'ops',
    enabled BOOLEAN NOT NULL DEFAULT true,
    max_retries INTEGER NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 0 AND 10),
    webhook_slug TEXT UNIQUE,
    webhook_secret TEXT,
    next_run_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS automation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automation_id UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'success', 'failed')),
    attempt INTEGER NOT NULL DEFAULT 1,
    trigger_source TEXT,
    input JSONB NOT NULL DEFAULT '{}'::jsonb,
    output TEXT,
    error TEXT,
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automation_id UUID REFERENCES automations(id) ON DELETE SET NULL,
    source_run_id UUID REFERENCES automation_runs(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warn', 'critical')),
    read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS automations_enabled_idx ON automations (enabled, trigger_type);
CREATE INDEX IF NOT EXISTS automation_runs_automation_idx ON automation_runs (automation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_read_idx ON notifications (read, created_at DESC);
