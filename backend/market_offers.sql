-- Shared by the API and desktop importer. Statement markers avoid SQL splitting.
-- The columns match the grouping below, so SQLite can count and page offers from
-- this index alone, without sorting or reading the listings themselves.
CREATE INDEX IF NOT EXISTS idx_native_listing_offers ON native_listing_observations(
    server, game_item_id, guild_id, guild_name, seller_name, total_price, quantity,
    level, quality, trait_id, observed_at, expires_at, uid, location);
-- @statement
-- Every name an item has been listed under, so search does not read each listing.
CREATE TABLE IF NOT EXISTS listing_names (
    game_item_id INTEGER NOT NULL, item_name TEXT NOT NULL,
    PRIMARY KEY(game_item_id, item_name)
) WITHOUT ROWID;
-- @statement
CREATE TRIGGER IF NOT EXISTS listing_name_added AFTER INSERT ON native_listing_observations BEGIN
    INSERT INTO listing_names SELECT NEW.game_item_id, COALESCE(NEW.item_name, '')
    WHERE NOT EXISTS (SELECT 1 FROM listing_names WHERE game_item_id = NEW.game_item_id AND item_name = COALESCE(NEW.item_name, ''));
END;
-- @statement
CREATE TRIGGER IF NOT EXISTS listing_name_changed AFTER UPDATE OF item_name ON native_listing_observations BEGIN
    INSERT INTO listing_names SELECT NEW.game_item_id, COALESCE(NEW.item_name, '')
    WHERE NOT EXISTS (SELECT 1 FROM listing_names WHERE game_item_id = NEW.game_item_id AND item_name = COALESCE(NEW.item_name, ''));
END;
-- @statement
CREATE TRIGGER IF NOT EXISTS legacy_listing_name_added AFTER INSERT ON guild_trader_listings
WHEN NEW.game_item_id IS NOT NULL BEGIN
    INSERT INTO listing_names SELECT NEW.game_item_id, COALESCE(NEW.item_name, '')
    WHERE NOT EXISTS (SELECT 1 FROM listing_names WHERE game_item_id = NEW.game_item_id AND item_name = COALESCE(NEW.item_name, ''));
END;
-- @statement
-- Start with the listings already stored. Runs once, while the table is empty.
INSERT OR IGNORE INTO listing_names
SELECT game_item_id, COALESCE(item_name, '') FROM native_listing_observations WHERE NOT EXISTS (SELECT 1 FROM listing_names)
UNION SELECT game_item_id, COALESCE(item_name, '') FROM guild_trader_listings
WHERE game_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM listing_names);
