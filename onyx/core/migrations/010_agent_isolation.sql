-- Onyx 7.3 Stage 15: every private row knows its agent. Safe to apply more than once.
-- agent_id NULL means "common": memories with no known author, domain packs, system notices.
-- Everything else without an owner goes to the main agent. Otherwise no agent would list it,
-- while the routines would keep running.

ALTER TABLE memories ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;
ALTER TABLE automations ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;
ALTER TABLE visual_cards ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;
-- The log holds arguments and results of tools. It goes away together with the agent.
ALTER TABLE tool_audit_log ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS memories_agent_idx ON memories (agent_id);
CREATE INDEX IF NOT EXISTS automations_agent_idx ON automations (agent_id);
CREATE INDEX IF NOT EXISTS notifications_agent_idx ON notifications (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS visual_cards_agent_idx ON visual_cards (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tool_audit_log_agent_idx ON tool_audit_log (agent_id);

-- Until Stage 15 an isolated agent wrote its memories into the common pool. Give rows back to their author.
UPDATE memories m
SET agent_id = s.agent_id
FROM sessions s
WHERE m.agent_id IS NULL AND m.source_session_id = s.id AND s.agent_id IS NOT NULL;

UPDATE visual_cards c
SET agent_id = s.agent_id
FROM sessions s
WHERE c.agent_id IS NULL AND c.conversation_id = s.id AND s.agent_id IS NOT NULL;

UPDATE automations SET agent_id = (SELECT id FROM agents WHERE is_default) WHERE agent_id IS NULL;
UPDATE visual_cards SET agent_id = (SELECT id FROM agents WHERE is_default) WHERE agent_id IS NULL;
UPDATE tool_approvals SET agent_id = (SELECT id FROM agents WHERE is_default) WHERE agent_id IS NULL;
UPDATE skill_proposals SET agent_id = (SELECT id FROM agents WHERE is_default) WHERE agent_id IS NULL;

-- What a routine reported belongs to the owner of the routine. The titles cover routines deleted since then,
-- reminders for auctions and the morning insights, which speak about the common conversations.
UPDATE notifications n
SET agent_id = COALESCE(
    (SELECT a.agent_id FROM automations a WHERE a.id = n.automation_id),
    (SELECT id FROM agents WHERE is_default)
)
WHERE n.agent_id IS NULL
  AND (
      n.automation_id IS NOT NULL
      OR n.title LIKE 'Автоматизация: %' OR n.title LIKE 'Грешка: %'
      OR n.title IN ('Предстоящ търг', 'Сутрешен Onyx Инсайт')
  );

-- Deleting an agent must also remove its conversations, approvals and proposals.
-- With SET NULL they stayed behind without an owner and became readable by the default agent.
DO $$
DECLARE
    item RECORD;
BEGIN
    FOR item IN
        SELECT con.conname, rel.relname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE con.contype = 'f'
          AND nsp.nspname = current_schema()
          AND con.confrelid = 'agents'::regclass
          AND con.confdeltype <> 'c'
          AND rel.relname IN ('sessions', 'tool_approvals', 'skill_proposals')
    LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', item.relname, item.conname);
        EXECUTE format(
            'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE',
            item.relname, item.conname
        );
    END LOOP;
END $$;
