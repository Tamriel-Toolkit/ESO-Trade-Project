"""The uploader's own queue. Everything read from the game waits here until the website confirms it."""
import hashlib
import json
import os
import sqlite3
import time
from contextlib import closing
from pathlib import Path

# Released entries never change. Add a new one to change the tables.
MIGRATIONS = ["""
CREATE TABLE sources (path TEXT PRIMARY KEY, content_hash TEXT NOT NULL, captured_at INTEGER NOT NULL);
CREATE TABLE uploads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server TEXT NOT NULL,
    account INTEGER,
    kind TEXT NOT NULL CHECK (kind IN ('market', 'gear', 'traits')),
    slot TEXT,
    hash TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt INTEGER NOT NULL DEFAULT 0,
    problem TEXT
);
CREATE UNIQUE INDEX uploads_once ON uploads (server, COALESCE(account, 0), hash);
CREATE TABLE rejected (
    record_hash TEXT PRIMARY KEY, source TEXT NOT NULL, kind TEXT NOT NULL,
    reason TEXT NOT NULL, record TEXT NOT NULL, rejected_at INTEGER NOT NULL
);
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
""", """
CREATE TABLE uploads_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server TEXT NOT NULL,
    account INTEGER,
    kind TEXT NOT NULL CHECK (kind IN ('market', 'roster', 'gear', 'traits')),
    slot TEXT,
    hash TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt INTEGER NOT NULL DEFAULT 0,
    problem TEXT
);
INSERT INTO uploads_new SELECT * FROM uploads;
DROP TABLE uploads;
ALTER TABLE uploads_new RENAME TO uploads;
CREATE UNIQUE INDEX uploads_once ON uploads (server, COALESCE(account, 0), hash);
"""]
BATCH = 500
KINDS = (("observations", "observation"), ("purchases", "purchase"))


def home():
    """Where the uploader keeps its files, outside the game's folder and this project."""
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~/.local/share")
    return os.environ.get("ESOTRADE_HOME") or os.path.join(base, "ESOTrade")


class Spool:
    def __init__(self, path):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.db = sqlite3.connect(path, timeout=10, isolation_level=None)
        try:
            self.db.execute("PRAGMA journal_mode = WAL")
            # A confirmed write must survive a power cut, because the scans are then cleared from the game's file.
            self.db.execute("PRAGMA synchronous = FULL")
            with self.change():
                version = self.db.execute("PRAGMA user_version").fetchone()[0]
                if version > len(MIGRATIONS):
                    raise RuntimeError("The upload queue was made by a newer uploader. Update this one.")
                for number in range(version, len(MIGRATIONS)):
                    for statement in MIGRATIONS[number].split(";\n"):
                        self.db.execute(statement)
                    self.db.execute(f"PRAGMA user_version = {number + 1}")
        except BaseException:
            self.db.close()
            raise

    def close(self):
        self.db.close()

    def change(self):
        return Change(self.db)

    def setting(self, name, default=None):
        row = self.db.execute("SELECT value FROM settings WHERE name = ?", (name,)).fetchone()
        return json.loads(row[0]) if row else default

    def remember(self, name, value):
        self.db.execute("INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", (name, json.dumps(value)))

    # These run inside the caller's change().
    def add(self, server, account, kind, payload, slot=None, next_attempt=0, problem=None):
        text = json.dumps(payload, sort_keys=True)
        if slot:
            # Only the newest gear or research of a character matters.
            self.db.execute("DELETE FROM uploads WHERE server = ? AND account IS ? AND slot = ?", (server, account, slot))
        self.db.execute("""INSERT OR IGNORE INTO uploads (server, account, kind, slot, hash, payload, created_at, next_attempt, problem)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (server, account, kind, slot, hashlib.sha256(text.encode()).hexdigest(), text, int(time.time()), next_attempt, problem))

    def add_market(self, server, account, region, observations, purchases):
        for name, records in (("observations", observations), ("purchases", purchases)):
            for start in range(0, len(records), BATCH):
                self.add(server, account, "market", {"lifecycle_version": 1, "server": region, name: records[start:start + BATCH]})

    def set_aside(self, source, records):
        """Keep refused records and the reason. They are never deleted automatically."""
        for kind, reason, record in records:
            digest = hashlib.sha256(f"{source}\0{kind}\0{record}".encode()).hexdigest()
            self.db.execute("INSERT OR IGNORE INTO rejected VALUES (?, ?, ?, ?, ?, ?)", (digest, source, kind, reason[:300], record, int(time.time())))

    def adopt(self, old_database, server):
        """Take over what the older uploader left waiting in the website's own database. That file is only read."""
        if self.setting("adopted") or not os.path.exists(old_database):
            return 0
        with closing(sqlite3.connect(Path(old_database).resolve().as_uri() + "?mode=ro", uri=True)) as old:
            def rows(table, query):
                found = old.execute("SELECT 1 FROM sqlite_master WHERE name = ?", (table,)).fetchone()
                return [json.loads(row[0]) for row in old.execute(query)] if found else []
            batches = rows("native_listing_outbox", "SELECT payload FROM native_listing_outbox ORDER BY rowid")
            pending = rows("native_listing_catalog_pending", "SELECT payload FROM native_listing_catalog_pending")
            refused = []
            if old.execute("SELECT 1 FROM sqlite_master WHERE name = 'native_listing_rejected'").fetchone():
                refused = old.execute("SELECT * FROM native_listing_rejected").fetchall()
        with self.change():
            for batch in batches:
                self.add_market(server, None, batch["server"], batch.get("observations", []), batch.get("purchases", []))
            for region in ("NA", "EU"):
                self.add_market(server, None, region, [item for item in pending if item["server"] == region], [])
            self.db.executemany("INSERT OR IGNORE INTO rejected VALUES (?, ?, ?, ?, ?, ?)", refused)
            self.remember("adopted", True)
        return len(batches) + bool(pending)


class Change:
    """One transaction: all of it is stored, or none of it."""
    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db.execute("BEGIN IMMEDIATE")

    def __exit__(self, kind, error, trace):
        try:
            self.db.execute("ROLLBACK" if kind else "COMMIT")
        except sqlite3.Error:
            if self.db.in_transaction:
                self.db.execute("ROLLBACK")
            if not kind:
                raise
