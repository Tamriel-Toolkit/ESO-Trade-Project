// What builds cost right now, several at a time, for lists.
// Every rule here matches /api/builds/:id/deals, so a list never disagrees with the build's own page.
const { offersSql } = require('./marketplace_filters');
const { CHARACTER_GEAR_SQL, compareGear, matchesPiece, setToFind, traitIds, usableLevel } = require('./build_gear');

const MAX_BUILDS = 25;
const OFFERS_PER_PIECE = 12; // The build page looks at this many too.

function addBuildCostRoutes(app, { dbGet, dbAll, getAuthUserId, notSuspended }) {
    /** The cheapest offer for each piece of each build. Takes { buildId: [{ target_item, status }] }. */
    async function costs(builds, server, level) {
        const wanted = Object.values(builds).flat().filter(piece => piece.target_item.is_tradeable);
        const sets = [...new Set(wanted.map(piece => setToFind(piece.target_item).toLowerCase()))];
        const ids = [...new Set(wanted.map(piece => piece.target_item.game_item_id).filter(Boolean))];
        const raw = name => `CASE WHEN json_valid(i.metadata) THEN CAST(json_extract(i.metadata, '$.raw.${name}') AS INTEGER) END AS ${name}`;
        const items = !wanted.length ? [] : await dbAll(`
            SELECT i.game_item_id, ${['equip_type', 'armor_type', 'weapon_type'].map(raw).join(', ')},
                CASE WHEN json_valid(i.metadata) THEN LOWER(COALESCE(NULLIF(TRIM(i.set_name), ''), json_extract(i.metadata, '$.set.name'))) END AS set_name
            FROM items i WHERE i.game_item_id IN (SELECT game_item_id FROM listing_names)
                AND (i.game_item_id IN (SELECT value FROM json_each(?)) OR (json_valid(i.metadata)
                    AND LOWER(COALESCE(NULLIF(TRIM(i.set_name), ''), json_extract(i.metadata, '$.set.name'))) IN (SELECT value FROM json_each(?))))
        `, [JSON.stringify(ids), JSON.stringify(sets)]);
        const candidates = wanted.map(piece => [piece, items.filter(item => matchesPiece(piece.target_item, item)).map(item => item.game_item_id)]);
        const itemIds = JSON.stringify([...new Set(candidates.flatMap(([, found]) => found))]);
        const offers = {};
        if (itemIds !== '[]') for (const offer of await dbAll(`
            WITH offers AS MATERIALIZED (
                SELECT o.id, o.game_item_id, o.price, o.active_stacks,
                    COALESCE(NULLIF(o.trait_id, 0), CASE WHEN json_valid(i.metadata) THEN CAST(json_extract(i.metadata, '$.trait_id') AS INTEGER) END, 0) AS trait_id
                FROM (${offersSql(server, 'SELECT value FROM json_each(?)')}) o
                LEFT JOIN items i ON i.game_item_id = o.game_item_id
                WHERE ${usableLevel(level)}
            )
            SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY game_item_id, trait_id ORDER BY price, id) AS place FROM offers)
            WHERE place <= ${OFFERS_PER_PIECE} ORDER BY price, id`, [itemIds, itemIds])) {
            (offers[offer.game_item_id] ||= []).push(offer);
        }
        const listingsFor = new Map(candidates.map(([piece, found]) => {
            const traits = traitIds(piece.target_item.trait_name);
            const right = offer => !traits.length || traits.includes(offer.trait_id);
            const all = found.flatMap(id => offers[id] || []).filter(offer => piece.status !== 'trait_mismatch' || right(offer));
            return [piece, all.sort((a, b) => right(b) - right(a) || a.price - b.price || a.id - b.id).slice(0, OFFERS_PER_PIECE)];
        }));
        return Object.fromEntries(Object.entries(builds).map(([id, pieces]) => {
            const used = {}; // Two rings need two listings, not the same one twice.
            const cost = { needed: pieces.length, listed: 0, gold: 0 };
            for (const piece of pieces) {
                const pick = listingsFor.get(piece)?.find(offer => (used[offer.id] || 0) < offer.active_stacks);
                if (!pick) continue;
                used[pick.id] = (used[pick.id] || 0) + 1;
                cost.listed++;
                cost.gold += pick.price;
            }
            return [id, cost];
        }));
    }

    /**
     * GET /api/build-costs?ids=1,2&server=NA&character_id=7
     * `needed` pieces are left to get, `listed` of them are for sale, and those cost `gold`.
     */
    app.get('/api/build-costs', async (req, res) => {
        const { ids, server = 'NA', character_id: characterId } = req.query;
        if (typeof ids !== 'string' || !/^\d{1,15}(,\d{1,15})*$/.test(ids) || ids.split(',').length > MAX_BUILDS) {
            return res.status(400).json({ error: `Choose 1 to ${MAX_BUILDS} builds.` });
        }
        if (!['NA', 'EU'].includes(server)) return res.status(400).json({ error: 'Server must be NA or EU.' });
        if (characterId !== undefined && !/^\d{1,15}$/.test(characterId)) return res.status(400).json({ error: 'Choose a character.' });
        try {
            let gear = null, level;
            if (characterId) {
                res.set('Cache-Control', 'private, no-store');
                const viewer = await getAuthUserId(req);
                if (!viewer) return res.status(401).json({ error: 'Sign in to compare your character.' });
                const character = await dbGet('SELECT level FROM characters WHERE id = ? AND user_id = ?', [characterId, viewer]);
                if (!character) return res.status(404).json({ error: 'Character not found.' });
                level = character.level;
                gear = await dbAll(CHARACTER_GEAR_SQL, [characterId]);
            }
            const pieces = {};
            for (const item of await dbAll(`SELECT bi.* FROM build_items bi JOIN builds b ON b.id = bi.build_id
                WHERE b.id IN (SELECT value FROM json_each(?)) AND ${notSuspended('b.user_id')} ORDER BY bi.build_id, bi.slot_id`, [JSON.stringify(ids.split(',').map(Number))])) {
                (pieces[item.build_id] ||= []).push(item);
            }
            const builds = Object.fromEntries(Object.entries(pieces).map(([id, items]) => [id, gear
                ? compareGear(items, gear).filter(piece => piece.status !== 'matched')
                : items.map(target_item => ({ target_item, status: 'missing' }))]));
            res.json({ success: true, server, costs: await costs(builds, server, level) });
        } catch (err) {
            console.error('Error pricing builds:', err.message);
            res.status(500).json({ error: 'Couldn’t load what these builds cost.' });
        }
    });
}

module.exports = { addBuildCostRoutes };
