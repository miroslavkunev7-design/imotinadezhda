-- Onyx 7.3 Stage 11 skill/tool proposals. Safe to apply more than once.

CREATE TABLE IF NOT EXISTS skill_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
    conversation_id UUID,
    kind TEXT NOT NULL CHECK (kind IN ('skill', 'tool')),
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    skill_markdown TEXT,
    tool_name TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'installed', 'declined')),
    created_at TIMESTAMPTZ DEFAULT now(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS skill_proposals_status_idx
    ON skill_proposals (status, created_at DESC);
