-- Onyx 7.3 DOT Stage 4: per-Dot activity feed and native proactivity preferences.
-- Safe to apply more than once. Every row is scoped by tenant_id + dot_id.

CREATE TABLE IF NOT EXISTS dot_activity_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'task_run', 'handoff_in', 'handoff_out', 'memory_compact',
        'plugin_event', 'proactive_alert', 'system'
    )),
    severity TEXT NOT NULL CHECK (severity IN ('info', 'success', 'warning', 'error')),
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_activity_events_dot_idx
    ON dot_activity_events (tenant_id, dot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS dot_activity_events_unread_idx
    ON dot_activity_events (tenant_id, dot_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS dot_activity_events_tenant_idx
    ON dot_activity_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS dot_activity_events_proactive_idx
    ON dot_activity_events (tenant_id, dot_id, created_at DESC) WHERE event_type = 'proactive_alert';

CREATE TABLE IF NOT EXISTS dot_proactivity_prefs (
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    proactivity_level TEXT NOT NULL DEFAULT 'balanced'
        CHECK (proactivity_level IN ('off', 'low', 'balanced', 'high')),
    quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
    quiet_hours_end TEXT NOT NULL DEFAULT '08:00',
    timezone TEXT NOT NULL DEFAULT 'Europe/Sofia',
    allow_task_alerts BOOLEAN NOT NULL DEFAULT true,
    allow_handoff_alerts BOOLEAN NOT NULL DEFAULT true,
    allow_suggestions BOOLEAN NOT NULL DEFAULT true,
    daily_cap INTEGER NOT NULL DEFAULT 10 CHECK (daily_cap >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, dot_id)
);
CREATE INDEX IF NOT EXISTS dot_proactivity_prefs_dot_idx
    ON dot_proactivity_prefs (dot_id);
