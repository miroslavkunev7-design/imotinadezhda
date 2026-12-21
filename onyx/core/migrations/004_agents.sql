-- Onyx 7.3 Stage 6 agents. Safe to apply more than once.
-- 002 is tool audit, 003 is automations; this file is 004.

CREATE TABLE IF NOT EXISTS agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    icon TEXT,
    role TEXT,
    system_prompt TEXT NOT NULL,
    default_mode TEXT NOT NULL DEFAULT 'ops',
    default_depth TEXT NOT NULL DEFAULT 'auto',
    allowed_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
    memory_scope TEXT NOT NULL DEFAULT 'shared' CHECK (memory_scope IN ('shared', 'isolated')),
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE SET NULL;

INSERT INTO agents (
    name, slug, icon, role, system_prompt, default_mode, default_depth,
    allowed_tools, memory_scope, is_default
)
SELECT
    'Onyx 7.3',
    'onyx-7-3',
    'onyx',
    'default',
    'Ти си Onyx 7.3 — локалният оперативен мозък на Миро.',
    'ops',
    'auto',
    '[]'::jsonb,
    'shared',
    true
WHERE NOT EXISTS (SELECT 1 FROM agents WHERE is_default = true OR slug = 'onyx-7-3');

CREATE UNIQUE INDEX IF NOT EXISTS agents_one_default_idx
    ON agents (is_default) WHERE is_default = true;
