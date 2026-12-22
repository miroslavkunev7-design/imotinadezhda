-- Onyx 7.3 Module 2: what a conversation has seen, search in old conversations, preferences, projects and decisions
-- of one agent. Safe to apply more than once.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------- conversations
-- The compact result of a command or a tool: what the Studio draws again and, under "text", what the model reads later.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS payload JSONB;
-- A very long message keeps only its beginning in the index: a tsvector has a size limit and the message must be saved.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS search tsvector
    GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, left(content, 100000))) STORED;
-- One vector for a question together with its answer, kept with the answer.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS embedding vector(1024);

CREATE INDEX IF NOT EXISTS messages_search_idx ON messages USING gin (search);
CREATE INDEX IF NOT EXISTS messages_content_trgm_idx ON messages USING gin (content gin_trgm_ops);

-- The older part of a long conversation in a few sentences, and how many messages from its start it covers.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS summary TEXT;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS summary_count INTEGER NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------- preferences
ALTER TABLE preferences ADD COLUMN IF NOT EXISTS id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE preferences ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------- projects and decisions
ALTER TABLE projects ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS instructions TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL;

-- Until now one name or key could exist only once for everybody.
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_name_key;
DO $$
DECLARE
    old_key TEXT;
BEGIN
    SELECT con.conname INTO old_key
    FROM pg_constraint con
    WHERE con.conrelid = 'preferences'::regclass AND con.contype = 'p'
      AND con.conkey = ARRAY[(
          SELECT attnum FROM pg_attribute WHERE attrelid = 'preferences'::regclass AND attname = 'key'
      )];
    IF old_key IS NOT NULL THEN
        EXECUTE format('ALTER TABLE preferences DROP CONSTRAINT %I', old_key);
        ALTER TABLE preferences ADD PRIMARY KEY (id);
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS preferences_agent_key_idx ON preferences (agent_id, key) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX IF NOT EXISTS projects_agent_name_idx ON projects (agent_id, name) NULLS NOT DISTINCT;
CREATE INDEX IF NOT EXISTS decisions_agent_idx ON decisions (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sessions_project_idx ON sessions (project_id, updated_at DESC);

-- These rows came only from conversations of agents with the common memory. They go to the main agent, as in 010.
UPDATE preferences p SET agent_id = d.id FROM agents d
WHERE d.is_default AND p.agent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM preferences o WHERE o.agent_id = d.id AND o.key = p.key);
UPDATE projects p SET agent_id = d.id FROM agents d
WHERE d.is_default AND p.agent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM projects o WHERE o.agent_id = d.id AND o.name = p.name);
UPDATE decisions SET agent_id = d.id FROM agents d WHERE d.is_default AND decisions.agent_id IS NULL;

-- A file stays in the folder of the agent. Here is only which project uses it and its text in parts.
CREATE TABLE IF NOT EXISTS project_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    title TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'reading' CHECK (state IN ('reading', 'ready', 'failed')),
    note TEXT,
    stamp TEXT,
    added_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (project_id, path)
);

CREATE TABLE IF NOT EXISTS project_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_id UUID NOT NULL REFERENCES project_files(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding vector(1024),
    UNIQUE (file_id, position)
);

CREATE INDEX IF NOT EXISTS project_chunks_project_idx ON project_chunks (project_id);
CREATE INDEX IF NOT EXISTS project_chunks_waiting_idx ON project_chunks (file_id) WHERE embedding IS NULL;
CREATE INDEX IF NOT EXISTS memories_waiting_idx ON memories (created_at) WHERE embedding IS NULL;
