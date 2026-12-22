-- Onyx 7.3 Stage 22 / Module 10: plugins, connections and sync live here and nowhere else. Safe to apply more than once.
-- Every row belongs to one agent. Secrets are Fernet ciphertext; the key is a file on the server, never in the base.

-- 62 Plugins: where the files are, what the owner saw and allowed, and the calls.
ALTER TABLE agent_plugins ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'catalog';
ALTER TABLE agent_plugins ADD COLUMN IF NOT EXISTS tools_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS agent_plugin_calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    plugin_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    ok BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_plugin_calls_agent_idx ON agent_plugin_calls (agent_id, created_at DESC);

-- 64 Connections: a mailbox by IMAP/SMTP and a calendar by CalDAV or ICS next to the six services.
ALTER TABLE agent_connectors ADD COLUMN IF NOT EXISTS last_health TIMESTAMPTZ;
ALTER TABLE agent_connectors ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE agent_connectors DROP CONSTRAINT IF EXISTS agent_connectors_provider_check;
ALTER TABLE agent_connectors ADD CONSTRAINT agent_connectors_provider_check CHECK (
    provider IN ('mail', 'calendar', 'gmail', 'google_calendar', 'google_drive', 'notion', 'slack', 'github')
);
ALTER TABLE agent_connectors DROP CONSTRAINT IF EXISTS agent_connectors_auth_type_check;
ALTER TABLE agent_connectors ADD CONSTRAINT agent_connectors_auth_type_check CHECK (
    auth_type IN ('pat', 'oauth2', 'imap', 'password', 'ics')
);

-- A sign-in at Google, Slack, Notion or GitHub that waits for the person to come back. One use, ten minutes.
CREATE TABLE IF NOT EXISTS agent_oauth_states (
    state TEXT PRIMARY KEY,
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    secret_ciphertext TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 66 Sync: the records, where each came from and who may get it, the pair on the other side, and the conflicts.
CREATE TABLE IF NOT EXISTS agent_sync_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'note',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    origin TEXT NOT NULL DEFAULT 'local',
    share_with JSONB NOT NULL DEFAULT '[]'::jsonb,
    content_hash TEXT NOT NULL,
    previous JSONB NOT NULL DEFAULT '[]'::jsonb,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_sync_records_agent_idx ON agent_sync_records (agent_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_sync_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    record_id UUID NOT NULL REFERENCES agent_sync_records(id) ON DELETE CASCADE,
    remote_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    UNIQUE (agent_id, provider, record_id),
    UNIQUE (agent_id, provider, remote_id)
);

CREATE TABLE IF NOT EXISTS agent_sync_conflicts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    record_id UUID NOT NULL REFERENCES agent_sync_records(id) ON DELETE CASCADE,
    remote_id TEXT NOT NULL,
    local_json JSONB NOT NULL,
    remote_json JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS agent_sync_conflicts_open_idx
    ON agent_sync_conflicts (agent_id, provider, record_id) WHERE status = 'open';

-- 69 Approvals: the outcome goes back to the conversation that asked; secret values are kept only as ciphertext.
ALTER TABLE tool_approvals ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL;
ALTER TABLE tool_approvals ADD COLUMN IF NOT EXISTS arguments_ciphertext TEXT;

-- 68 Safety: the owner's level for each agent, and what was stopped.
ALTER TABLE agent_settings ADD COLUMN IF NOT EXISTS safety_level TEXT NOT NULL DEFAULT 'standard';
CREATE TABLE IF NOT EXISTS safety_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    direction TEXT NOT NULL,
    category TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS safety_events_agent_idx ON safety_events (agent_id, created_at DESC);
