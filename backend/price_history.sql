-- Shared by the API and desktop importer. Statement markers avoid SQL splitting.
-- Every distinct listing is kept once, permanently, without seller or guild names.
-- These are asking prices. A listing disappearing does not mean it sold.
CREATE TABLE IF NOT EXISTS listing_price_history (
    server TEXT NOT NULL,
    uid TEXT NOT NULL,
    game_item_id INTEGER NOT NULL,
    quality INTEGER NOT NULL,
    trait_id INTEGER NOT NULL,
    level INTEGER NOT NULL,
    unit_price REAL NOT NULL CHECK(unit_price > 0),
    quantity INTEGER NOT NULL,
    observed_at INTEGER NOT NULL,
    PRIMARY KEY(server, uid)
) WITHOUT ROWID;
-- @statement
CREATE INDEX IF NOT EXISTS idx_price_history_item
ON listing_price_history(server, game_item_id, quality, trait_id, level, observed_at, unit_price);
-- @statement
-- Prices are only comparable between listings with the same quality, trait and level.
CREATE TABLE IF NOT EXISTS listing_price_stats (
    server TEXT NOT NULL, game_item_id INTEGER NOT NULL, quality INTEGER NOT NULL,
    trait_id INTEGER NOT NULL, level INTEGER NOT NULL,
    median_price REAL NOT NULL, low_price REAL NOT NULL, high_price REAL NOT NULL,
    sample_count INTEGER NOT NULL, first_observed_at INTEGER NOT NULL, last_observed_at INTEGER NOT NULL,
    refreshed_at INTEGER NOT NULL,
    PRIMARY KEY(server, game_item_id, quality, trait_id, level)
) WITHOUT ROWID;
-- @statement
CREATE TABLE IF NOT EXISTS listing_price_stale (
    server TEXT NOT NULL, game_item_id INTEGER NOT NULL, quality INTEGER NOT NULL,
    trait_id INTEGER NOT NULL, level INTEGER NOT NULL,
    PRIMARY KEY(server, game_item_id, quality, trait_id, level)
) WITHOUT ROWID;
-- @statement
CREATE TRIGGER IF NOT EXISTS mark_price_stale AFTER INSERT ON listing_price_history BEGIN
    INSERT OR IGNORE INTO listing_price_stale
    VALUES (NEW.server, NEW.game_item_id, NEW.quality, NEW.trait_id, NEW.level);
END;
-- @statement
-- The one place that decides when there is enough data: at least 5 samples.
CREATE VIEW IF NOT EXISTS listing_typical_prices AS
SELECT server, game_item_id, quality, trait_id, level, sample_count, first_observed_at, last_observed_at,
       CASE WHEN sample_count >= 5 THEN median_price END AS typical_price,
       CASE WHEN sample_count >= 5 THEN low_price END AS low_price,
       CASE WHEN sample_count >= 5 THEN high_price END AS high_price
FROM listing_price_stats;
-- @statement
-- Start with the listings already stored. Runs once, while history is empty.
INSERT OR IGNORE INTO listing_price_history
SELECT server, uid, game_item_id, quality, trait_id, level, total_price * 1.0 / quantity, quantity, observed_at
FROM native_listing_observations
WHERE NOT EXISTS (SELECT 1 FROM listing_price_history);
