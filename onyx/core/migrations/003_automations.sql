-- Onyx 7.3 Stage 5 automations. Safe to apply more than once.
-- Stage 4 remains 002_tool_audit.sql; this file is 003 on purpose.

CREATE TABLE IF NOT EXISTS automations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT true,
    trigger_type TEXT NOT NULL CHECK (trigger_type IN ('cron', 'interval', 'webhook', 'file_watch')),
    trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    prompt TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'ops',
    depth TEXT NOT NULL DEFAULT 'auto',
    timezone TEXT NOT NULL DEFAULT 'Europe/Sofia',
    max_retries INTEGER NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 0 AND 10),
    webhook_secret TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS automation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    automation_id UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'success', 'failed')),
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
    run_id UUID REFERENCES automation_runs(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'success', 'error')),
    read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS automations_enabled_idx ON automations (enabled, trigger_type);
CREATE INDEX IF NOT EXISTS automation_runs_automation_idx ON automation_runs (automation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_read_idx ON notifications (read, created_at DESC);
