// Research lines and traits as the game numbers them, and which gear can be researched for each.
const { offersSql } = require('./marketplace_filters');
const { requirement, traitIds } = require('./build_gear');

const WEAPON = [[1, 'Powered'], [2, 'Charged'], [3, 'Precise'], [4, 'Infused'], [5, 'Defending'], [6, 'Training'], [7, 'Sharpened'], [8, 'Decisive'], [26, 'Nirnhoned']];
const ARMOR = [[11, 'Sturdy'], [12, 'Impenetrable'], [13, 'Reinforced'], [14, 'Well-Fitted'], [15, 'Training'], [16, 'Infused'], [17, 'Invigorating'], [18, 'Divines'], [25, 'Nirnhoned']];
const JEWELRY = [[21, 'Healthy'], [22, 'Arcane'], [23, 'Robust'], [28, 'Swift'], [29, 'Harmony'], [30, 'Triune'], [31, 'Bloodthirsty'], [32, 'Protective'], [33, 'Infused']];

const weapon = (craft, name, type) => ({ craft, name, traits: WEAPON, key: `weapon-${type}` });
const armor = (craft, weight, name, slot) => ({ craft, name, traits: ARMOR, key: `armor-${weight}-${slot}` });
const LINES = [
    weapon('Blacksmithing', 'Axe', 1), weapon('Blacksmithing', 'Mace', 2), weapon('Blacksmithing', 'Sword', 3), weapon('Blacksmithing', 'Battle Axe', 5),
    weapon('Blacksmithing', 'Maul', 6), weapon('Blacksmithing', 'Greatsword', 4), weapon('Blacksmithing', 'Dagger', 11),
    armor('Blacksmithing', 3, 'Cuirass', 3), armor('Blacksmithing', 3, 'Sabatons', 10), armor('Blacksmithing', 3, 'Gauntlets', 13), armor('Blacksmithing', 3, 'Helm', 1),
    armor('Blacksmithing', 3, 'Greaves', 9), armor('Blacksmithing', 3, 'Pauldron', 4), armor('Blacksmithing', 3, 'Girdle', 8),
    armor('Clothier', 1, 'Robe & Jerkin', 3), armor('Clothier', 1, 'Shoes', 10), armor('Clothier', 1, 'Gloves', 13), armor('Clothier', 1, 'Hat', 1),
    armor('Clothier', 1, 'Breeches', 9), armor('Clothier', 1, 'Epaulets', 4), armor('Clothier', 1, 'Sash', 8),
    armor('Clothier', 2, 'Jack', 3), armor('Clothier', 2, 'Boots', 10), armor('Clothier', 2, 'Bracers', 13), armor('Clothier', 2, 'Helmet', 1),
    armor('Clothier', 2, 'Guards', 9), armor('Clothier', 2, 'Arm Cops', 4), armor('Clothier', 2, 'Belt', 8),
    weapon('Woodworking', 'Bow', 8), weapon('Woodworking', 'Inferno Staff', 12), weapon('Woodworking', 'Ice Staff', 13), weapon('Woodworking', 'Lightning Staff', 15),
    weapon('Woodworking', 'Restoration Staff', 9), { craft: 'Woodworking', name: 'Shield', traits: ARMOR, key: 'shield' },
    { craft: 'Jewelry', name: 'Necklace', traits: JEWELRY, key: 'necklace' }, { craft: 'Jewelry', name: 'Ring', traits: JEWELRY, key: 'ring' },
];
// Names used by older defaults and by some addon versions.
const OLD_NAMES = { battleaxe: 'Battle Axe', pauldrons: 'Pauldron', robe: 'Robe & Jerkin', jerkin: 'Robe & Jerkin' };
const LINE_KEYS = new Map(LINES.map(line => [line.name.toLowerCase(), line.key]));
const lineKey = name => LINE_KEYS.get(String(OLD_NAMES[String(name).toLowerCase()] || name).toLowerCase());

const DEFAULT_ROWS = LINES.flatMap(line => line.traits.map(([id, name]) => [line.craft, line.name, id, name]));

function gearKey({ equip_type, armor_type, weapon_type }) {
    if (equip_type === 12) return 'ring';
    if (equip_type === 2) return 'necklace';
    if (equip_type === 7 || weapon_type === 14) return 'shield';
    return weapon_type > 0 ? `weapon-${weapon_type}` : `armor-${armor_type}-${equip_type}`;
}

/** Up to `limit` cheapest listings for each trait, matched by the item's type and never by its name. */
async function findResearchListings(dbAll, server, missing, limit) {
    const raw = path => `CAST(json_extract(i.metadata, '$.raw.${path}') AS INTEGER)`;
    const gear = `SELECT i.game_item_id FROM items i WHERE i.game_item_id IN (SELECT game_item_id FROM listing_names)
        AND json_valid(i.metadata) AND ${raw('type')} IN (1, 2)`;
    const rows = await dbAll(`
        WITH offers AS (
            SELECT o.id, o.game_item_id, o.price, o.quantity, o.quality, o.server, ${raw('equip_type')} AS equip_type, ${raw('armor_type')} AS armor_type,
                ${raw('weapon_type')} AS weapon_type, COALESCE(NULLIF(o.trait_id, 0), CAST(json_extract(i.metadata, '$.trait_id') AS INTEGER), 0) AS trait_id
            FROM (${offersSql(server, gear)}) o JOIN items i ON i.game_item_id = o.game_item_id
            WHERE o.price > 0
        ), ranked AS (
            SELECT *, ROW_NUMBER() OVER (PARTITION BY equip_type, armor_type, weapon_type, trait_id ORDER BY price, id) AS place FROM offers WHERE trait_id > 0
        )
        SELECT ranked.*, ranked.id AS listing_id, COALESCE(n.item_name, l.item_name, c.name) AS item_name, c.icon_url,
            COALESCE(n.guild_name, l.guild_name) AS guild_name, COALESCE(n.location, l.location) AS location, COALESCE(n.seller_name, l.seller_name) AS seller_name
        FROM ranked JOIN items c ON c.game_item_id = ranked.game_item_id
        LEFT JOIN native_listing_observations n ON n.id = -ranked.id
        LEFT JOIN guild_trader_listings l ON l.id = ranked.id
        WHERE place <= ? ORDER BY ranked.price, ranked.id`, [limit]);
    const byKey = new Map();
    for (const row of rows) {
        const key = `${gearKey(row)}/${row.trait_id}`;
        byKey.set(key, [...(byKey.get(key) || []), row]);
    }
    return missing.map(trait => {
        const key = lineKey(trait.equipment_type);
        const listings = [...new Set([trait.trait_id, ...traitIds(trait.trait_name)])].flatMap(id => byKey.get(`${key}/${id}`) || [])
            .sort((a, b) => a.price - b.price || a.id - b.id).slice(0, limit)
            .map(({ equip_type, armor_type, weapon_type, place, id, ...listing }) => listing);
        return {
            crafting_type: trait.crafting_type, equipment_type: trait.equipment_type, trait_id: trait.trait_id, trait_name: trait.trait_name,
            cheapest_price: listings[0]?.price ?? null, cheapest_listing: listings[0] || null, all_listings: listings,
        };
    });
}

/** SQL for a trait's status now. Research finishes by itself in the game, also when nothing was uploaded since. */
const statusNow = row => `CASE WHEN ${row}.research_status = 'RESEARCHING' AND datetime(${row}.completes_at) <= datetime('now') THEN 'COMPLETED' ELSE ${row}.research_status END`;

/** Whether a character can change a worn piece to the trait its build wants: yes, no, or null when the site can't tell. */
async function transmuteCheck(characterId, dbAll) {
    const rows = await dbAll(`SELECT equipment_type, trait_id, trait_name, ${statusNow('r')} AS research_status FROM character_trait_research r WHERE character_id = ?`, [characterId]);
    // All unknown means research was never uploaded, not that nothing is known.
    if (!rows.some(row => row.research_status !== 'UNKNOWN')) return () => null;
    return ({ target_item: target, equipped_item: worn }) => {
        const need = requirement(target);
        const key = gearKey({ equip_type: worn.equip_type || need.equip[0], armor_type: worn.armor_type || need.armor, weapon_type: worn.weapon_type || (need.weapons.length === 1 ? need.weapons[0] : 0) });
        const ids = traitIds(target.trait_name);
        const row = rows.find(other => lineKey(other.equipment_type) === key && (ids.includes(other.trait_id) || other.trait_name === target.trait_name));
        return row ? row.research_status === 'COMPLETED' : null;
    };
}

/** Gives a character that has never synced a full list of unknown traits. */
async function ensureResearchRows(characterId, run, get) {
    const { total, synced, old } = await get(`SELECT COUNT(*) AS total, COALESCE(SUM(research_status <> 'UNKNOWN'), 0) AS synced,
        COALESCE(SUM(equipment_type = 'Battleaxe'), 0) AS old FROM character_trait_research WHERE character_id = ?`, [characterId]);
    // Older defaults had wrong names and trait numbers. Replace them only while they still say nothing.
    if (total && !(old && !synced)) return;
    if (total) await run('DELETE FROM character_trait_research WHERE character_id = ?', [characterId]);
    for (let start = 0; start < DEFAULT_ROWS.length; start += 100) {
        const batch = DEFAULT_ROWS.slice(start, start + 100);
        await run(`INSERT INTO character_trait_research (character_id, crafting_type, equipment_type, trait_id, trait_name)
            VALUES ${batch.map(() => '(?, ?, ?, ?, ?)').join(', ')}`, batch.flatMap(row => [characterId, ...row]));
    }
}

/** A sync that covers every line replaces unknown rows it does not mention, such as old default names. */
async function dropUnmentionedRows(characterId, traits, run) {
    const lines = new Set(traits.map(trait => trait.equipment_type));
    if (lines.size < LINES.length) return;
    await run(`DELETE FROM character_trait_research WHERE character_id = ? AND research_status = 'UNKNOWN'
        AND equipment_type || '/' || trait_id NOT IN (SELECT value FROM json_each(?))`,
    [characterId, JSON.stringify(traits.map(trait => `${trait.equipment_type}/${trait.trait_id}`))]);
}

module.exports = { DEFAULT_ROWS, dropUnmentionedRows, ensureResearchRows, findResearchListings, gearKey, lineKey, statusNow, transmuteCheck };
