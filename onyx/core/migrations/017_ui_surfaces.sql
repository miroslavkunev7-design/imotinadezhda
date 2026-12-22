-- Onyx 7.3 Module 5: drafts with their versions, web apps with their versions, filled forms. Safe to apply more than once.
-- canvas_docs came with 011. From here on Postgres is where the drafts live; old canvas.sqlite files are moved in at start.

CREATE TABLE IF NOT EXISTS canvas_versions (
    document_id UUID NOT NULL REFERENCES canvas_docs(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, version)
);
CREATE INDEX IF NOT EXISTS canvas_docs_conversation_idx ON canvas_docs (conversation_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS web_apps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS web_apps_agent_idx ON web_apps (agent_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS web_apps_conversation_idx ON web_apps (conversation_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS web_app_versions (
    app_id UUID NOT NULL REFERENCES web_apps(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    request TEXT NOT NULL DEFAULT '',
    html TEXT NOT NULL,
    css TEXT NOT NULL DEFAULT '',
    js TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (app_id, version)
);

CREATE TABLE IF NOT EXISTS form_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    form_key TEXT NOT NULL,
    title TEXT NOT NULL,
    answers JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_entries_form_idx ON form_entries (form_key, created_at DESC);
