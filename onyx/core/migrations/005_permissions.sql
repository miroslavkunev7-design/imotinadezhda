-- Onyx 7.3 Stage 9 tool permissions. Safe to apply more than once.

CREATE TABLE IF NOT EXISTS tool_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tool_name TEXT NOT NULL,
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    policy TEXT NOT NULL CHECK (policy IN ('always_allow', 'auto_review', 'needs_approval', 'blocked')),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS tool_permissions_global_uidx
    ON tool_permissions (tool_name) WHERE agent_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tool_permissions_agent_uidx
    ON tool_permissions (tool_name, agent_id) WHERE agent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS tool_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tool_name TEXT NOT NULL,
    arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
    agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
    policy TEXT NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'executed')),
    result JSONB,
    created_at TIMESTAMPTZ DEFAULT now(),
    decided_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS tool_approvals_status_idx ON tool_approvals (status, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_settings (
    agent_id UUID PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
    skills JSONB NOT NULL DEFAULT '[]'::jsonb,
    notifications_enabled BOOLEAN NOT NULL DEFAULT true,
    piper_voice TEXT,
    updated_at TIMESTAMPTZ DEFAULT now()
);
