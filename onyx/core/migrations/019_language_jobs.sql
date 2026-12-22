-- Onyx 7.3 Module 7: long translations and transcriptions that go on in the background, and the agent's own terms.
-- Safe to apply more than once.

CREATE TABLE IF NOT EXISTS language_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('transcribe', 'translate')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    title TEXT NOT NULL DEFAULT '',
    arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
    progress TEXT NOT NULL DEFAULT '',
    result JSONB,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS language_jobs_agent_idx ON language_jobs (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS language_jobs_waiting_idx ON language_jobs (created_at) WHERE status IN ('queued', 'running');

CREATE TABLE IF NOT EXISTS translation_terms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    source_lang TEXT NOT NULL,
    target_lang TEXT NOT NULL,
    source_term TEXT NOT NULL,
    target_term TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS translation_terms_once_idx
    ON translation_terms (agent_id, source_lang, target_lang, lower(source_term));
