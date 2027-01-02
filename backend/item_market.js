// What an item costs: price history, current offers and the builds that use it.
const { nameMatch, offersSql, searchWords } = require('./marketplace_filters');
const { closestWords } = require('./close_names');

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

// Which prices moved: the last 7 days against the 21 before. Both need enough listings to say anything.
const CHANGE = { recent: 7, span: 28, listings: 5, atLeast: 0.1, shown: 5, cheapest: 20, freshMs: 1800000 };

/** One item's change, or null when it is too small. `rows` are its listings of the whole span. */
function priceChange(rows, now) {
    const split = now - CHANGE.recent * DAY;
    const sorted = list => list.map(row => row.unit_price).sort((a, b) => a - b);
    // Absurd prices are judged within their own period, or a real jump would look like one.
    const [before, after] = [rows.filter(row => row.observed_at < split), rows.filter(row => row.observed_at >= split)].map(part => {
        const middle = median(sorted(part));
        return part.filter(row => row.unit_price >= middle / 4 && row.unit_price <= middle * 4);
    });
    if (before.length < CHANGE.listings || after.length < CHANGE.listings) return null;
    const [was, price] = [median(sorted(before)), median(sorted(after))];
    if (price < CHANGE.cheapest || Math.abs(price / was - 1) < CHANGE.atLeast) return null;
    const days = new Map();
    for (const row of [...before, ...after]) {
        const day = Math.floor(row.observed_at / DAY);
        days.set(day, [...(days.get(day) || []), row.unit_price]);
    }
    // Each day takes the two before it along, so a single listing doesn't bend the line.
    const around = day => [day - 2, day - 1, day].flatMap(other => days.get(other) || []).sort((a, b) => a - b);
    return { price, was, change: price / was - 1, days: [...days.keys()].sort((a, b) => a - b).map(day => ({ day, price: median(around(day)) })) };
}

function addPriceChangeRoutes(app, { dbAll, traitNames, cleanName }) {
    const kept = {};
    async function changes(server) {
        const now = Math.floor(Date.now() / 1000);
        const [from, split] = [now - CHANGE.span * DAY, now - CHANGE.recent * DAY];
        const same = 'game_item_id, quality, trait_id, level';
        const rows = await dbAll(`SELECT ${same}, unit_price, observed_at FROM listing_price_history
            WHERE server = ? AND observed_at >= ? AND (${same}) IN (
                SELECT ${same} FROM listing_price_history WHERE server = ? AND observed_at >= ? GROUP BY ${same}
                HAVING SUM(observed_at >= ?) >= ${CHANGE.listings} AND SUM(observed_at < ?) >= ${CHANGE.listings})`, [server, from, server, from, split, split]);
        const groups = new Map();
        for (const row of rows) {
            const key = [row.game_item_id, row.quality, row.trait_id, row.level].join();
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(row);
        }
        const moved = [...groups.values()].map(group => {
            const { game_item_id, quality, trait_id, level } = group[0];
            return { game_item_id, quality, trait_id, level, ...priceChange(group, now) };
        }).filter(item => item.change);
        const size = ({ price, was }) => Math.abs(Math.log(price / was));
        const top = list => list.sort((a, b) => size(b) - size(a)).slice(0, CHANGE.shown);
        const [up, down] = [top(moved.filter(item => item.change > 0)), top(moved.filter(item => item.change < 0))];
        const named = new Map((await dbAll('SELECT game_item_id, name, icon_url FROM items WHERE game_item_id IN (SELECT value FROM json_each(?))',
            [JSON.stringify([...up, ...down].map(item => item.game_item_id))])).map(row => [row.game_item_id, row]));
        const shown = item => ({ ...item, item_name: cleanName(named.get(item.game_item_id)?.name), item_icon: named.get(item.game_item_id)?.icon_url || null, trait_name: traitNames[item.trait_id] || null });
        return { up: up.map(shown), down: down.map(shown) };
    }

    app.get('/api/price-changes', async (req, res) => {
        const { server = 'NA' } = req.query;
        if (!['NA', 'EU'].includes(server)) return res.status(400).json({ error: 'Choose a server.' });
        try {
            if (!kept[server] || Date.now() - kept[server].at > CHANGE.freshMs) {
                const found = { at: Date.now(), result: changes(server) };
                kept[server] = found;
                // A failed look is not kept.
                found.result.catch(() => { if (kept[server] === found) delete kept[server]; });
            }
            const result = await kept[server].result;
            res.set('Cache-Control', 'private, max-age=300').json({ success: true, server, ...result });
        } catch (err) {
            console.error('Error comparing prices:', err.message);
            res.status(500).json({ error: 'Couldn’t compare prices.' });
        }
    });
}

// Finding a set's pieces reads the whole catalog, which only changes when it is imported.
const SETS_KEPT = 100;
const PIECES_FRESH_MS = 3600000;

function addSetMarketRoutes(app, { dbAll, notSuspended, traitNames, cleanName, findSet }) {
    const kept = new Map();
    async function piecesOf(name) {
        const known = kept.get(name);
        if (known && Date.now() - known.at < PIECES_FRESH_MS) return known.pieces;
        const raw = path => `CAST(json_extract(metadata, '$.raw.${path}') AS INTEGER)`;
        const rows = await dbAll(`SELECT game_item_id, name, icon_url, category, subcategory, rarity, CAST(json_extract(metadata, '$.trait_id') AS INTEGER) AS trait_id,
                ${raw('equip_type')} AS equip_type, ${raw('armor_type')} AS armor_type, ${raw('weapon_type')} AS weapon_type
            FROM items WHERE json_valid(metadata) AND json_extract(metadata, '$.set.name') = ? COLLATE NOCASE ORDER BY game_item_id`, [name]);
        const pieces = new Map();
        for (const { game_item_id, name: itemName, icon_url, category, subcategory, rarity, trait_id, ...type } of rows) {
            const piece = pieces.get(itemName) || { game_item_id, item_name: cleanName(itemName), item_icon: icon_url, item_category: category, item_subcategory: subcategory, item_rarity: rarity, ...type, traits: new Map() };
            piece.traits.set(game_item_id, trait_id || 0);
            pieces.set(itemName, piece);
        }
        if (kept.size >= SETS_KEPT) kept.delete(kept.keys().next().value);
        kept.set(name, { at: Date.now(), pieces: [...pieces.values()] });
        return kept.get(name).pieces;
    }

    app.get('/api/sets/:name/market', async (req, res) => {
        const { server = 'NA' } = req.query;
        if (!['NA', 'EU'].includes(server)) return res.status(400).json({ error: 'Choose a server.' });
        const set = findSet(req.params.name);
        if (!set) return res.status(404).json({ error: 'Set not found.' });
        try {
            const pieces = await piecesOf(set.name);
            const ids = pieces.flatMap(piece => [...piece.traits.keys()]);
            // The cheapest offer of each item in each trait. Gear for level 50 comes before gear that is soon outgrown.
            const offers = !ids.length ? [] : await dbAll(`WITH ranked AS (
                    SELECT o.*, COUNT(*) OVER one AS offers, ROW_NUMBER() OVER (one ORDER BY o.level BETWEEN 2 AND 49, o.price, o.id) AS place
                    FROM (${offersSql(server, 'SELECT value FROM json_each(?)')}) o WINDOW one AS (PARTITION BY o.game_item_id, o.trait_id))
                SELECT r.game_item_id, r.trait_id, r.price, r.quality, r.level, r.offers, r.seen_at,
                    COALESCE(n.guild_name, l.guild_name) AS guild_name, COALESCE(n.location, l.location) AS location
                FROM ranked r LEFT JOIN native_listing_observations n ON n.id = -r.id LEFT JOIN guild_trader_listings l ON l.id = r.id
                WHERE r.place = 1 ORDER BY r.level BETWEEN 2 AND 49, r.price`, [JSON.stringify(ids), JSON.stringify(ids)]);
            const builds = await dbAll(`SELECT b.id, b.title, b.class, b.role, COUNT(*) AS pieces FROM build_items bi JOIN builds b ON b.id = bi.build_id
                WHERE bi.set_name IN (?, ?) COLLATE NOCASE AND ${notSuspended('b.user_id')}
                GROUP BY b.id ORDER BY b.is_curated DESC, pieces DESC, b.id DESC LIMIT 6`, [set.name, `Perfected ${set.name}`]);
            res.json({ success: true, server,
                set: { name: set.name, category: set.category, source: set.source, is_tradeable: set.is_tradeable, bonuses: set.bonuses || [] },
                pieces: pieces.map(({ traits, ...piece }) => ({ ...piece, offers: offers.filter(offer => traits.has(offer.game_item_id)).map(offer => {
                    const trait_id = offer.trait_id || traits.get(offer.game_item_id);
                    return { ...offer, trait_id, trait_name: traitNames[trait_id] || null };
                }) })),
                builds });
        } catch (err) {
            console.error('Error loading set prices:', err.message);
            res.status(500).json({ error: 'Couldn’t load prices for this set.' });
        }
    });
    return piecesOf;
}

/** Sets and items whose name has every word typed, for the list under the search box. */
function addSuggestionRoutes(app, { dbAll, cleanName, findSets }) {
    app.get('/api/search/suggestions', async (req, res) => {
        const { q = '', server = 'NA' } = req.query;
        if (!['NA', 'EU'].includes(server)) return res.status(400).json({ error: 'Choose a server.' });
        if (typeof q !== 'string' || q.length > 160) return res.status(400).json({ error: 'Type a shorter name.' });
        const typed = searchWords(q).map(word => word.toLowerCase());
        if (typed.join('').length < 2) return res.json({ success: true, sets: [], items: [] });
        const plain = name => searchWords(name).join(' ').toLowerCase();
        const find = async words => {
            // Names that start with what was typed come first, then names with a word that does.
            const rank = name => { const text = plain(name); return text.startsWith(words.join(' ')) ? 0 : ` ${text}`.includes(` ${words[0]}`) ? 1 : 2; };
            const sets = findSets().filter(set => !set.name.startsWith('Perfected ') && words.every(word => plain(set.name).includes(word)))
                .sort((a, b) => rank(a.name) - rank(b.name) || b.is_tradeable - a.is_tradeable || a.name.localeCompare(b.name))
                .slice(0, 3).map(({ name, icon_url, is_tradeable }) => ({ name, icon_url, is_tradeable }));
            // Only items someone has listed, so every suggestion has prices to show.
            const match = nameMatch('i.name', words);
            const rows = await dbAll(`SELECT i.game_item_id, i.name, i.icon_url, i.rarity FROM items i
                WHERE i.game_item_id IN (SELECT game_item_id FROM listing_names) AND ${match.sql} ORDER BY i.game_item_id`, match.params);
            const ids = JSON.stringify(rows.map(row => row.game_item_id));
            const offers = !rows.length ? [] : await dbAll(`SELECT o.game_item_id, MIN(o.price) AS price, COUNT(*) AS offers
                FROM (${offersSql(server, 'SELECT value FROM json_each(?)')}) o GROUP BY o.game_item_id`, [ids, ids]);
            const offerOf = new Map(offers.map(offer => [offer.game_item_id, offer]));
            // Every trait of an item has its own ID. One suggestion stands for all of them and opens the cheapest.
            const items = new Map();
            for (const row of rows) {
                const name = cleanName(row.name);
                const offer = offerOf.get(row.game_item_id);
                const item = items.get(name) || { name, game_item_id: row.game_item_id, icon_url: row.icon_url, quality: row.rarity, price: null, offers: 0 };
                if (offer && (item.price === null || offer.price < item.price)) Object.assign(item, { game_item_id: row.game_item_id, icon_url: row.icon_url, quality: row.rarity, price: offer.price });
                item.offers += offer?.offers || 0;
                items.set(name, item);
            }
            return { sets, items: [...items.values()].sort((a, b) => rank(a.name) - rank(b.name) || b.offers - a.offers || a.name.localeCompare(b.name)).slice(0, 6) };
        };
        try {
            const found = await find(typed);
            if (found.sets.length || found.items.length) return res.json({ success: true, ...found });
            const listed = await dbAll('SELECT DISTINCT name FROM items WHERE game_item_id IN (SELECT game_item_id FROM listing_names)');
            const names = new Set([...findSets().map(set => set.name), ...listed.map(row => cleanName(row.name))].map(plain));
            const words = closestWords(typed, [...names].map(name => name.split(' ')));
            res.json({ success: true, ...(words ? { ...await find(words), close: true } : found) });
        } catch (err) {
            console.error('Error loading search suggestions:', err.message);
            res.status(500).json({ error: 'Couldn’t load suggestions.' });
        }
    });
}

module.exports = { addPriceChangeRoutes, addSuggestionRoutes, addSetMarketRoutes, addItemMarketRoutes, dailyPrices };
