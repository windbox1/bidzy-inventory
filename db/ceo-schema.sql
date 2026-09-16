CREATE TABLE IF NOT EXISTS ceo_sessions (token_hash TEXT PRIMARY KEY, owner_hash TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ceo_sessions_expiry ON ceo_sessions(expires_at);
CREATE TABLE IF NOT EXISTS ceo_login_limits (client_hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, reset_at INTEGER NOT NULL);
