-- Set while an account is suspended. Its builds and requests are hidden until it is restored.
ALTER TABLE users ADD COLUMN suspended_at INTEGER;

-- One report per person for each build or request. Kept after a decision so it can't be sent again.
CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('build', 'request')),
    content_id INTEGER NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('spam', 'scam', 'offensive', 'copied', 'other')),
    details TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    resolved_at INTEGER,
    UNIQUE (reporter_id, kind, content_id)
);
CREATE INDEX idx_reports_open ON reports(kind, content_id) WHERE resolved_at IS NULL;

CREATE TRIGGER reports_follow_builds AFTER DELETE ON builds BEGIN
    DELETE FROM reports WHERE kind = 'build' AND content_id = OLD.id;
END;
CREATE TRIGGER reports_follow_requests AFTER DELETE ON trade_requests BEGIN
    DELETE FROM reports WHERE kind = 'request' AND content_id = OLD.id;
END;

-- Every decision, kept when the content is gone. It holds numbers and the moderator's note, not the content.
CREATE TABLE moderation_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    moderator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (action IN ('keep', 'remove', 'suspend', 'restore', 'add-moderator', 'remove-moderator')),
    kind TEXT CHECK (kind IN ('build', 'request')),
    content_id INTEGER,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
