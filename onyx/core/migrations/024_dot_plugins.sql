-- Onyx 7.3 Stage 1 / DeepShark DOT: real plugin permission, extra site providers, login challenges.
-- Safe to apply more than once. Secrets stay Fernet ciphertext; plaintext never belongs in these tables.

ALTER TABLE agent_connectors ADD COLUMN IF NOT EXISTS permission_mode TEXT NOT NULL DEFAULT 'always_allow';
ALTER TABLE agent_connectors DROP CONSTRAINT IF EXISTS agent_connectors_permission_mode_check;
ALTER TABLE agent_connectors ADD CONSTRAINT agent_connectors_permission_mode_check CHECK (
    permission_mode IN ('always_allow', 'ask', 'blocked')
);

ALTER TABLE agent_connectors DROP CONSTRAINT IF EXISTS agent_connectors_provider_check;
ALTER TABLE agent_connectors ADD CONSTRAINT agent_connectors_provider_check CHECK (
    provider IN (
        'mail', 'calendar', 'gmail', 'google_calendar', 'google_drive', 'notion', 'slack', 'github',
        'telegram', 'imot_bg', 'alo_bg', 'olx_bg', 'facebook'
    )
);
ALTER TABLE agent_connectors DROP CONSTRAINT IF EXISTS agent_connectors_auth_type_check;
ALTER TABLE agent_connectors ADD CONSTRAINT agent_connectors_auth_type_check CHECK (
    auth_type IN ('pat', 'oauth2', 'imap', 'password', 'ics', 'api_key', 'credentials', 'browser_session')
);

CREATE TABLE IF NOT EXISTS site_login_challenges (
    challenge_id TEXT PRIMARY KEY,
    session_id TEXT,
    agent_id TEXT,
    domain TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    challenge_type TEXT NOT NULL CHECK (challenge_type IN ('login', 'otp_2fa', 'confirm_saved_login')),
    fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS site_login_challenges_expires_idx ON site_login_challenges (expires_at);
