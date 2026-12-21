-- Onyx Stage 4 tool audit log. Safe to apply more than once.

CREATE TABLE IF NOT EXISTS tool_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tool_name TEXT NOT NULL,
    arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
    ok BOOLEAN NOT NULL,
    result_preview TEXT,
    error TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tool_audit_log_created_idx
    ON tool_audit_log (created_at DESC);
