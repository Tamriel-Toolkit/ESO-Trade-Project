// Values are ESO EquipType / ArmorType / WeaponType from catalog metadata.raw,
// not BAG_WORN slot IDs and not translated item-name substrings.
const SLOT_IDS = { head: [1], neck: [2], chest: [3], shoulders: [4], 'one-hand': [5], 'two-hand': [6], 'off-hand': [5, 7], waist: [8], legs: [9], feet: [10], ring: [12], hands: [13], 'main-hand': [5, 6, 14] };
const WEIGHT_IDS = { light: 1, medium: 2, heavy: 3 };
const WEAPON_IDS = { axe: 1, mace: 2, sword: 3, greatsword: 4, battleaxe: 5, maul: 6, bow: 8, 'restoration-staff': 9, dagger: 11, 'inferno-staff': 12, 'ice-staff': 13, shield: 14, 'lightning-staff': 15 };

const TRAIT_NAME_TO_IDS = {
    "powered": [1],
    "charged": [2],
    "precise": [3],
    "infused": [4, 16, 33],
    "defending": [5],
    "training": [6, 15],
    "sharpened": [7],
    "decisive": [8],
    "intricate": [9, 20, 27],
    "ornate": [10, 19, 24],
    "sturdy": [11],
    "impenetrable": [12],
    "reinforced": [13],
    "well-fitted": [14],
    "well fitted": [14],
    "invigorating": [17],
    "divines": [18],
    "nirnhoned": [25, 26],
    "healthy": [21],
    "arcane": [22],
    "robust": [23],
    "swift": [28],
    "harmony": [29],
    "triune": [30],
    "bloodthirsty": [31],
    "protective": [32],
    "quickened": [34, 43, 52],
    "prolific": [35, 44, 53],
    "focused": [36, 45, 54],
    "shattering": [37, 46, 55],
    "aggressive": [38, 47, 56],
    "soothing": [39, 48, 57],
    "augmented": [40, 49, 58],
    "bolstered": [41, 50, 59],
    "vigorous": [42, 51, 60]
};

function appendEquipmentFilters(query, conditions, params) {
    const metadata = "CASE WHEN json_valid(i.metadata) THEN i.metadata ELSE '{}' END";
    if (query.set !== undefined && query.set !== '') {
        if (typeof query.set !== 'string' || !query.set.trim() || query.set.length > 160) throw new Error('Invalid set filter.');
        conditions.push(`COALESCE(NULLIF(TRIM(i.set_name), ''), json_extract(${metadata}, '$.set.name')) = ? COLLATE NOCASE`);
        params.push(query.set.trim());
    }
    for (const [key, mapping, path] of [['slot', SLOT_IDS, 'equip_type'], ['weight', WEIGHT_IDS, 'armor_type'], ['weapon', WEAPON_IDS, 'weapon_type']]) {
        if (query[key] === undefined || query[key] === '') continue;
        if (typeof query[key] !== 'string' || !Object.hasOwn(mapping, query[key])) throw new Error(`Invalid ${key} filter.`);
        const values = [].concat(mapping[query[key]]);
        conditions.push(`CAST(json_extract(${metadata}, '$.raw.${path}') AS INTEGER) IN (${values.map(() => '?').join(', ')})`);
        params.push(...values);
    }
}

// "mothers sorrow" and "Sorrow, Mother's" both find "Mother's Sorrow": apostrophes
// and accents are ignored, and every word has to appear somewhere in the name.
function searchWords(search) {
    return String(search).normalize('NFD').replace(/[\u0300-\u036f'\u2018\u2019`]/g, '')
        .split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12);
}
const plainName = column => `REPLACE(REPLACE(REPLACE(${column}, '''', ''), '\u2019', ''), '\u00e2', 'a')`;

const nameLike = column => `${plainName(column)} LIKE ?`;

/** Every word has to appear in at least one of the places given as nameLike conditions. */
function wordsMatch(words, places) {
    if (!words.length) return { sql: '0', params: [] };
    return {
        sql: words.map(() => `(${places.join(' OR ')})`).join(' AND '),
        params: words.flatMap(word => places.map(() => `%${word}%`)),
    };
}

function nameMatch(column, words) {
    if (!words.length) return { sql: '0', params: [] };
    return { sql: `(${words.map(() => `${plainName(column)} LIKE ?`).join(' AND ')})`, params: words.map(word => `%${word}%`) };
}

// One row per offer: identical stacks from one seller. Same rules as the
// guild_trader_active_listings view. SQLite does not push an item filter into a
// view, so it is placed inside both halves here. The first half is answered from
// idx_native_listing_offers alone; keep its columns and that index in step.
function offersSql(server, itemFilter = '') {
    if (!['NA', 'EU'].includes(server)) throw new Error('Unknown server.');
    const only = alias => itemFilter && `AND ${alias}.game_item_id IN (${itemFilter})`;
    return `
        SELECT -MIN(n.id) AS id, n.server, n.game_item_id, MAX(n.location) AS location, n.guild_name,
            n.total_price * 1.0 / n.quantity AS price, n.total_price, n.quantity, COUNT(*) AS active_stacks,
            n.level, n.quality, n.trait_id, MIN(n.expires_at) AS expires_at, MAX(n.observed_at) AS seen_at
        FROM native_listing_observations n
        WHERE n.server = '${server}' ${only('n')}
          AND n.observed_at >= CAST(strftime('%s', 'now') AS INTEGER) - 2592000
          AND (n.expires_at IS NULL OR n.expires_at > CAST(strftime('%s', 'now') AS INTEGER))
          AND NOT EXISTS (SELECT 1 FROM native_listing_tombstones t WHERE t.server = n.server AND t.uid = n.uid)
        GROUP BY n.server, n.game_item_id, n.guild_id, n.guild_name, n.seller_name,
            n.total_price, n.quantity, n.level, n.quality, n.trait_id
        UNION ALL
        SELECT l.id, l.server, l.game_item_id, l.location, l.guild_name,
            CASE WHEN l.total_price IS NOT NULL AND l.quantity > 0 THEN l.total_price * 1.0 / l.quantity ELSE l.price END,
            COALESCE(l.total_price, ROUND(l.price * l.quantity)), l.quantity, l.active_stacks,
            l.level, l.quality, l.trait_id, CAST(strftime('%s', l.expires_at) AS INTEGER), CAST(strftime('%s', l.discovered_at) AS INTEGER)
        FROM guild_trader_listings l
        WHERE l.server = '${server}' ${only('l')}
          AND (l.expires_at IS NULL OR datetime(l.expires_at) > datetime('now'))
          AND datetime(l.discovered_at) >= datetime('now', '-30 days')
          AND NOT EXISTS (
              SELECT 1 FROM native_listing_groups g
              WHERE g.server = l.server AND g.game_item_id = l.game_item_id
                AND g.guild_name = l.guild_name AND g.seller_name = l.seller_name
                AND g.quantity = l.quantity AND g.level = l.level AND g.quality = l.quality
                AND (g.trait_id = l.trait_id OR l.trait_id = 0)
                AND (g.total_price = COALESCE(l.total_price, ROUND(l.price * l.quantity))
                     OR ABS(g.total_price * 1.0 / g.quantity - l.price) <= 0.005)
          )`;
}

module.exports = { nameLike, wordsMatch, TRAIT_NAME_TO_IDS, offersSql, searchWords, nameMatch, appendEquipmentFilters, SLOT_IDS, WEIGHT_IDS, WEAPON_IDS };
