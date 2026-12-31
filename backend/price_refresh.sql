-- Recalculates typical prices for items with new listings, and once a day for the
-- rest so listings leave the 90-day window. Run inside the caller's transaction.
INSERT OR IGNORE INTO listing_price_stale
SELECT server, game_item_id, quality, trait_id, level FROM listing_price_stats
WHERE refreshed_at < CAST(strftime('%s', 'now') AS INTEGER) - 86400;
-- @statement
DELETE FROM listing_price_stats
WHERE (server, game_item_id, quality, trait_id, level) IN (SELECT * FROM listing_price_stale);
-- @statement
-- Prices more than 4 times above or below the first median are ignored, then the
-- median and range come from what is left.
INSERT INTO listing_price_stats
WITH recent AS (
    SELECT h.server, h.game_item_id, h.quality, h.trait_id, h.level, h.unit_price, h.observed_at,
           ROW_NUMBER() OVER item AS position,
           COUNT(*) OVER (PARTITION BY h.server, h.game_item_id, h.quality, h.trait_id, h.level) AS total
    FROM listing_price_stale s
    JOIN listing_price_history h USING (server, game_item_id, quality, trait_id, level)
    WHERE h.observed_at >= CAST(strftime('%s', 'now') AS INTEGER) - 7776000
    WINDOW item AS (PARTITION BY h.server, h.game_item_id, h.quality, h.trait_id, h.level ORDER BY h.unit_price)
), middle AS (
    SELECT server, game_item_id, quality, trait_id, level, AVG(unit_price) AS median
    FROM recent WHERE position IN ((total + 1) / 2, (total + 2) / 2)
    GROUP BY server, game_item_id, quality, trait_id, level
), kept AS (
    SELECT r.server, r.game_item_id, r.quality, r.trait_id, r.level, r.unit_price, r.observed_at,
           ROW_NUMBER() OVER item AS position,
           COUNT(*) OVER (PARTITION BY r.server, r.game_item_id, r.quality, r.trait_id, r.level) AS total
    FROM recent r JOIN middle m USING (server, game_item_id, quality, trait_id, level)
    WHERE r.unit_price BETWEEN m.median / 4 AND m.median * 4
    WINDOW item AS (PARTITION BY r.server, r.game_item_id, r.quality, r.trait_id, r.level ORDER BY r.unit_price)
)
SELECT server, game_item_id, quality, trait_id, level,
       AVG(CASE WHEN position IN ((total + 1) / 2, (total + 2) / 2) THEN unit_price END),
       MIN(unit_price), MAX(unit_price), COUNT(*), MIN(observed_at), MAX(observed_at),
       CAST(strftime('%s', 'now') AS INTEGER)
FROM kept GROUP BY server, game_item_id, quality, trait_id, level;
-- @statement
DELETE FROM listing_price_stale;
