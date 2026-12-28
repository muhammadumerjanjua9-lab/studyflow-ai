ALTER TABLE users ADD COLUMN password_enabled INTEGER NOT NULL DEFAULT 1;
CREATE TABLE google_identities (
    subject TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE oauth_flows (
    state_hash TEXT PRIMARY KEY,
    verifier TEXT NOT NULL,
    link_session_hash TEXT,
    expires INTEGER NOT NULL
);
