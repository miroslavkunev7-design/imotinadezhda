-- Onyx 7.3 Stage 21 / Module 10: plugins, native connectors, two-way sync.
-- Live secrets stay Fernet-encrypted in the per-agent SQLite file. Postgres keeps the operator mirror.

CREATE TABLE IF NOT EXISTS agent_plugins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    plugin_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('python', 'http', 'mcp-stdio', 'mcp-http')),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    manifest_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (agent_id, plugin_id)
);

CREATE TABLE IF NOT EXISTS agent_connectors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('gmail', 'google_calendar', 'google_drive', 'notion', 'slack', 'github')),
    auth_type TEXT NOT NULL CHECK (auth_type IN ('pat', 'oauth2', 'imap')),
    status TEXT NOT NULL DEFAULT 'disconnected',
    account_label TEXT,
    secret_ciphertext TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (agent_id, provider)
);

CREATE TABLE IF NOT EXISTS agent_sync_state (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    resource TEXT NOT NULL DEFAULT 'default',
    cursor TEXT,
    watermark TEXT,
    policy TEXT NOT NULL DEFAULT 'newest_wins'
        CHECK (policy IN ('local_wins', 'remote_wins', 'newest_wins', 'manual_review')),
    last_sync_at TIMESTAMPTZ,
    schedule_seconds INTEGER,
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (agent_id, provider, resource)
);

CREATE TABLE IF NOT EXISTS agent_sync_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    dry_run BOOLEAN NOT NULL DEFAULT FALSE,
    policy TEXT NOT NULL,
    summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_plugins_agent_idx ON agent_plugins (agent_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS agent_connectors_agent_idx ON agent_connectors (agent_id, provider);
CREATE INDEX IF NOT EXISTS agent_sync_runs_agent_idx ON agent_sync_runs (agent_id, created_at DESC);
