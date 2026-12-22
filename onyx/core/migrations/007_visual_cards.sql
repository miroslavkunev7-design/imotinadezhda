-- Onyx 7.3 Stage 12 visual cards. Safe to apply more than once.
-- Filename stays 007 because this stage starts from Stage 9 only.

CREATE TABLE IF NOT EXISTS visual_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
    card_type TEXT NOT NULL CHECK (card_type IN ('plan_accordion', 'progress_kpi', 'donut_chart', 'diagram', 'composite')),
    topic TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS visual_cards_conversation_idx
    ON visual_cards (conversation_id, created_at DESC);
