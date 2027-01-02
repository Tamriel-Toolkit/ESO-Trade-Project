// What an item costs: price history, current offers and the builds that use it.
const { offersSql } = require('./marketplace_filters');

const DAY = 86400;
const HISTORY_DAYS = 365;
const LISTINGS = 20;

const median = sorted => {
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * One row per UTC day that has listings: average, lowest and highest asking price each.
 * Uses the same rule as typical prices: more than 4 times above or below the median is ignored.
 */
function dailyPrices(rows) {
    if (!rows.length) return { days: [], ignored: 0 };
    const middle = median(rows.map(row => row.unit_price).sort((a, b) => a - b));
    const days = new Map();
    let ignored = 0;
    for (const { unit_price: price, observed_at: seen } of rows) {
        if (price < middle / 4 || price > middle * 4) { ignored += 1; continue; }
        const date = new Date(seen * 1000).toISOString().slice(0, 10);
        const day = days.get(date) || { date, sum: 0, lowest: price, highest: price, listings: 0 };
        day.sum += price;
        day.listings += 1;
        day.lowest = Math.min(day.lowest, price);
        day.highest = Math.max(day.highest, price);
        days.set(date, day);
    }
    return { ignored, days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
        .map(({ sum, ...day }) => ({ ...day, average: sum / day.listings })) };
}

function addItemMarketRoutes(app, { dbGet, dbAll, matchingItems, notSuspended, traitNames, cleanName }) {
    app.get('/api/items/:id/market', async (req, res) => {
        const whole = value => (typeof value === 'string' && /^\d{1,10}$/.test(value) ? Number(value) : null);
        const id = whole(req.params.id);
        const { server = 'NA' } = req.query;
        const asked = Object.fromEntries(['quality', 'trait', 'level'].map(key => [key, whole(req.query[key])]));
        if (id === null || !['NA', 'EU'].includes(server)
            || Object.entries(asked).some(([key, value]) => req.query[key] !== undefined && value === null)) {
            return res.status(400).json({ error: 'Choose an item and a server.' });
        }
        try {
            const setName = "COALESCE(CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.set.name') END, '')";
            const item = await dbGet(`SELECT game_item_id, name, icon_url, category, subcategory, rarity, metadata, ${setName} AS set_name FROM items WHERE game_item_id = ?`, [id]);
            if (!item) return res.status(404).json({ error: 'Item not found.' });

            // Each trait is an item of its own in the game, so one name covers several IDs.
            const family = await dbAll(`SELECT game_item_id, CASE WHEN json_valid(metadata) THEN CAST(json_extract(metadata, '$.trait_id') AS INTEGER) END AS trait_id
                FROM items WHERE name = ? AND ${setName} = ?`, [item.name, item.set_name]);
            const traitOf = new Map(family.map(row => [row.game_item_id, row.trait_id]));
            const ids = family.map(row => row.game_item_id);
            const variants = (await dbAll(`SELECT game_item_id, quality, trait_id AS listed_trait_id, level, sample_count AS price_sample_count,
                    typical_price, low_price AS typical_low_price, high_price AS typical_high_price,
                    first_observed_at AS price_first_seen_at, last_observed_at AS price_last_seen_at
                FROM listing_typical_prices WHERE server = ? AND game_item_id IN (${ids.map(() => '?').join(', ')})
                ORDER BY sample_count DESC, game_item_id, quality, level`, [server, ...ids]))
                .map(row => ({ ...row, trait_id: row.listed_trait_id || traitOf.get(row.game_item_id) || 0 }))
                .map(row => ({ ...row, trait_name: traitNames[row.trait_id] || null }));
            const fits = variant => (asked.quality ?? variant.quality) === variant.quality && (asked.trait ?? variant.trait_id) === variant.trait_id
                && (asked.level ?? variant.level) === variant.level;
            const isAsked = Object.values(asked).some(value => value !== null);
            const chosen = variants.find(variant => variant.game_item_id === id && fits(variant))
                || (isAsked ? null : variants.find(variant => variant.game_item_id === id) || variants[0]) || null;

            const history = !chosen ? [] : await dbAll(`SELECT unit_price, observed_at FROM listing_price_history
                WHERE server = ? AND game_item_id = ? AND quality = ? AND trait_id = ? AND level = ? AND observed_at >= ?`,
            [server, chosen.game_item_id, chosen.quality, chosen.listed_trait_id, chosen.level, Math.floor(Date.now() / 1000) - HISTORY_DAYS * DAY]);

            const offerItem = chosen?.game_item_id ?? id;
            const same = chosen ? 'WHERE o.quality = ? AND o.level = ? AND o.trait_id IN (0, ?)' : '';
            const listings = await dbAll(`SELECT o.id AS listing_id, o.game_item_id, o.price, o.total_price, o.quantity, o.active_stacks, o.level, o.quality, o.trait_id,
                    COALESCE(n.guild_name, l.guild_name) AS guild_name, COALESCE(n.location, l.location) AS location,
                    datetime(o.seen_at, 'unixepoch') AS discovered_at, COUNT(*) OVER () AS total
                FROM (${offersSql(server, '?')}) o
                LEFT JOIN native_listing_observations n ON n.id = -o.id
                LEFT JOIN guild_trader_listings l ON l.id = o.id
                ${same} ORDER BY o.price, o.id LIMIT ${LISTINGS}`,
            [offerItem, offerItem, ...(chosen ? [chosen.quality, chosen.level, chosen.trait_id] : [])]);

            // The same rule the shopping list uses, asked the other way round.
            const builds = [];
            if (item.set_name) {
                const pieces = await dbAll(`SELECT bi.*, b.title, b.class, b.role FROM build_items bi JOIN builds b ON b.id = bi.build_id
                    WHERE instr(lower(bi.set_name), lower(?)) > 0 AND bi.is_tradeable = 1 AND ${notSuspended('b.user_id')}
                    ORDER BY b.is_curated DESC, b.id DESC, bi.slot_id LIMIT 200`, [item.set_name.replace(/^Perfected /, '')]);
                for (const piece of pieces) {
                    if (builds.length === 6) break;
                    if (builds.some(build => build.id === piece.build_id)) continue;
                    const wanted = matchingItems(piece);
                    if (await dbGet(`SELECT 1 AS yes WHERE ? IN (${wanted.sql})`, [id, ...wanted.params])) {
                        builds.push({ id: piece.build_id, title: piece.title, class: piece.class, role: piece.role, slot_name: piece.slot_name });
                    }
                }
            }

            let metadata = {};
            try { metadata = JSON.parse(item.metadata) || {}; } catch { /* Shown without details. */ }
            const name = cleanName(item.name);
            const daily = dailyPrices(history);
            res.json({
                success: true, server,
                item: { game_item_id: id, item_name: name, item_icon: item.icon_url, item_category: item.category, item_subcategory: item.subcategory,
                    item_rarity: item.rarity, set_name: item.set_name || null, trait_id: traitOf.get(id) || 0, item_metadata: metadata },
                variants, chosen, history: daily.days, ignored: daily.ignored,
                total: listings[0]?.total || 0,
                listings: listings.map(({ total, ...row }) => ({ ...row, item_name: name, item_icon: item.icon_url,
                    trait_name: traitNames[row.trait_id || traitOf.get(row.game_item_id)] || null })),
                builds,
            });
        } catch (err) {
            console.error('Error loading item prices:', err.message);
            res.status(500).json({ error: 'Couldn’t load prices for this item.' });
        }
    });
}

module.exports = { addItemMarketRoutes, dailyPrices };
