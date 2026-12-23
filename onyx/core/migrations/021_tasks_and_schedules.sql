-- Stage 22, module 9: one-time routines, tasks that go on for days, approvals that continue the conversation.
-- Safe to apply more than once.

-- „Утре в 9 ми напомни“ е еднократна рутина.
ALTER TABLE automations DROP CONSTRAINT IF EXISTS automations_trigger_type_check;
ALTER TABLE automations ADD CONSTRAINT automations_trigger_type_check
    CHECK (trigger_type IN ('cron', 'interval', 'once', 'webhook', 'file_watch'));

-- Одобрението помни от кой разговор е, за да продължи работата там.
ALTER TABLE tool_approvals ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL;

-- Задача на агент: цел, план и докъде е стигнала. Продължава след изключен браузър и след рестарт.
CREATE TABLE IF NOT EXISTS agent_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    goal TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'working', 'waiting', 'paused', 'done', 'failed')),
    plan JSONB NOT NULL DEFAULT '[]'::jsonb,
    progress JSONB NOT NULL DEFAULT '[]'::jsonb,
    steps_done INTEGER NOT NULL DEFAULT 0,
    max_steps INTEGER NOT NULL DEFAULT 12 CHECK (max_steps BETWEEN 1 AND 60),
    every_seconds INTEGER NOT NULL DEFAULT 60 CHECK (every_seconds BETWEEN 10 AND 2592000),
    next_step_at TIMESTAMPTZ,
    last_result TEXT,
    question TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_tasks_agent_idx ON agent_tasks (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_tasks_due_idx ON agent_tasks (next_step_at) WHERE status IN ('open', 'working');
CREATE INDEX IF NOT EXISTS automation_runs_open_idx ON automation_runs (status) WHERE status IN ('queued', 'running');
