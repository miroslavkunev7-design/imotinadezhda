-- Onyx 7.3 Module 1: the parameters a conversation has settled (price, term, origin …). Safe to apply more than once.
-- One JSON document per conversation: {"values": {...}, "changed": [...], "history": [...], "import": {...}}.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS params JSONB NOT NULL DEFAULT '{}'::jsonb;
