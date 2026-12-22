-- Onyx 7.3 Stage 13 teachings and property watches. Safe to apply more than once.
-- Stages 10-12 are parallel; this file stays 008 as specified.

CREATE TABLE IF NOT EXISTS agent_teachings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    topic_key TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    history JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (agent_id, topic_key)
);

CREATE INDEX IF NOT EXISTS agent_teachings_agent_updated_idx
    ON agent_teachings (agent_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS property_watches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    source_url TEXT NOT NULL,
    city TEXT,
    property_type TEXT,
    start_price NUMERIC,
    deposit NUMERIC,
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    case_number TEXT,
    encumbrances JSONB NOT NULL DEFAULT '[]'::jsonb,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS property_watches_agent_idx
    ON property_watches (agent_id, ends_at);
