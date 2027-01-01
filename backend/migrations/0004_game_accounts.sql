-- ESO accounts the uploader found. Nothing is added to the site until the person says the account is theirs.
CREATE TABLE game_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_name TEXT NOT NULL COLLATE NOCASE,
    server TEXT NOT NULL CHECK (server IN ('NA', 'EU')),
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'linked', 'ignored')),
    roster TEXT NOT NULL,
    roster_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (user_id, account_name, server)
);

-- A name is no longer unique across the site: it changes, exists once per server, and anyone could claim it.
-- SQLite can't drop a unique column, so the table is copied. Foreign keys are off during an upgrade and checked at the end.
CREATE TABLE characters_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    name TEXT NOT NULL,
    class TEXT,
    level INTEGER DEFAULT 50,
    alliance INTEGER DEFAULT 1,
    is_master_crafter INTEGER DEFAULT 0,
    master_crafter_unlocked INTEGER DEFAULT 0,
    last_sync_at TEXT DEFAULT CURRENT_TIMESTAMP,
    game_account_id INTEGER REFERENCES game_accounts(id) ON DELETE CASCADE,
    native_id TEXT,
    hidden_at INTEGER,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);
INSERT INTO characters_new (id, user_id, name, class, level, alliance, is_master_crafter, master_crafter_unlocked, last_sync_at)
    SELECT id, user_id, name, class, level, alliance, is_master_crafter, master_crafter_unlocked, last_sync_at FROM characters;
-- Numbers of removed characters are never given out again.
UPDATE sqlite_sequence SET seq = (SELECT seq FROM sqlite_sequence WHERE name = 'characters') WHERE name = 'characters_new';
DROP TABLE characters;
ALTER TABLE characters_new RENAME TO characters;
CREATE UNIQUE INDEX characters_native ON characters(game_account_id, native_id);
CREATE INDEX characters_user ON characters(user_id);
