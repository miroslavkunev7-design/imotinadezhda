-- Onyx 7.3 DOT Stage 2: one continuous chat thread and long-term memory per Dot.
-- Safe to apply more than once. Verbatim history stays; compaction only marks older turns.

CREATE TABLE IF NOT EXISTS dot_threads (
    dot_id UUID PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_threads_tenant_idx ON dot_threads (tenant_id);

CREATE TABLE IF NOT EXISTS dot_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seq BIGSERIAL NOT NULL,
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'handoff')),
    content TEXT NOT NULL,
    session_id UUID,
    source_dot_id UUID,
    compacted BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS dot_messages_seq_idx ON dot_messages (seq);
CREATE INDEX IF NOT EXISTS dot_messages_dot_seq_idx ON dot_messages (dot_id, seq);
CREATE INDEX IF NOT EXISTS dot_messages_dot_created_idx ON dot_messages (dot_id, created_at);

CREATE TABLE IF NOT EXISTS dot_memory_summaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    content TEXT NOT NULL,
    covers_until_id UUID,
    covers_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_memory_summaries_dot_idx ON dot_memory_summaries (dot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS dot_memory_facts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dot_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    category TEXT NOT NULL CHECK (category IN ('fact', 'preference', 'decision', 'person', 'task_context')),
    content TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.7,
    pinned BOOLEAN NOT NULL DEFAULT false,
    source_message_id UUID,
    source_dot_id UUID,
    embedding_json TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dot_memory_facts_dot_idx ON dot_memory_facts (dot_id, pinned DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS dot_memory_facts_source_idx ON dot_memory_facts (source_dot_id);
