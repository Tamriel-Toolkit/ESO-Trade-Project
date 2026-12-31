-- When the owner opened a link sent to this address. NULL until then.
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;

-- One unused link of each kind per account. A new link replaces the old one.
CREATE TABLE account_links (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('reset', 'email')),
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL,
    UNIQUE (user_id, kind)
);
