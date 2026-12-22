-- Onyx 7.3 Stage 15: facts an agent learned from its own web research. Safe to apply more than once.
-- Every row belongs to exactly one agent; there is no shared or global row.

CREATE TABLE IF NOT EXISTS agent_learned_knowledge (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    topic_key TEXT NOT NULL,
    summary TEXT NOT NULL,
    facts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_url TEXT NOT NULL,
    source_title TEXT NOT NULL DEFAULT '',
    confidence REAL NOT NULL DEFAULT 0.8,
    version INTEGER NOT NULL DEFAULT 1,
    history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    embedding vector(1024),
    learned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (agent_id, topic_key)
);

ALTER TABLE agent_learned_knowledge ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_learned_knowledge ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'research';
-- How long the fact may be reused without a new check, and when it was last confirmed at the source.
ALTER TABLE agent_learned_knowledge ADD COLUMN IF NOT EXISTS ttl_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE agent_learned_knowledge ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- No HNSW index on purpose: an approximate index filtered by agent_id can miss an agent's own rows.
-- One agent has at most thousands of rows, so an exact scan through this index is fast and complete.
CREATE INDEX IF NOT EXISTS agent_learned_knowledge_agent_idx
    ON agent_learned_knowledge (agent_id, updated_at DESC);
