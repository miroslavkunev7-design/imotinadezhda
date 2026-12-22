-- Onyx 7.3 Stage 19: Canvas documents. The live store is SQLite per agent workspace.
-- This table is the Postgres mirror for operators who inspect the main database.

CREATE TABLE IF NOT EXISTS canvas_docs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('markdown', 'text', 'code')),
    content TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS canvas_docs_agent_idx
    ON canvas_docs (agent_id, updated_at DESC);
