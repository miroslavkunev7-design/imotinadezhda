-- Onyx 7.3 Stage 22, module 8: the index of the files an agent can find. Safe to apply more than once.
-- agent_id NULL is the common folder of the shared agents; an isolated agent has rows of its own.
-- The file on the disk is the truth. A row is only what was read from it and goes away with it.

CREATE TABLE IF NOT EXISTS library_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT '',
    bytes BIGINT NOT NULL DEFAULT 0,
    modified DOUBLE PRECISION NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    -- False while pages wait for reading (a long scan). The background pass comes back to them.
    complete BOOLEAN NOT NULL DEFAULT TRUE,
    -- Bulgarian stems made by our own code. Postgres has no Bulgarian dictionary.
    name_words TEXT NOT NULL DEFAULT '',
    body_words TEXT NOT NULL DEFAULT '',
    embedding vector(1024),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE library_files ADD COLUMN IF NOT EXISTS tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple'::regconfig, name_words), 'A') || setweight(to_tsvector('simple'::regconfig, body_words), 'B')
) STORED;

-- One row for a file, also in the common folder, where agent_id is NULL.
CREATE UNIQUE INDEX IF NOT EXISTS library_files_place_idx
    ON library_files (COALESCE(agent_id, '00000000-0000-0000-0000-000000000000'::uuid), path);
CREATE INDEX IF NOT EXISTS library_files_tsv_idx ON library_files USING GIN (tsv);
