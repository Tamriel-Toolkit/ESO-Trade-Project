// Compares the enchantment on worn gear with the one a build asks for. The game gives a description, such as
// "Adds 868 Maximum Magicka", and a build a short name, such as "Max Magicka". Both become one kind, or null when it isn't clear.
const { BUILD_SLOTS } = require('./build_gear');
const { offersSql } = require('./marketplace_filters');

/** What each kind is called, and the glyph that gives it. */
const KINDS = {
    armor: { magicka: ['Max Magicka', 'Magicka'], health: ['Max Health', 'Health'], stamina: ['Max Stamina', 'Stamina'], prismatic: ['Prismatic Defense', 'Prismatic Defense'] },
    weapon: {
        flame: ['Flame Damage', 'Flame'], frost: ['Frost Damage', 'Frost'], shock: ['Shock Damage', 'Shock'], poison: ['Poison Damage', 'Poison'], disease: ['Disease Damage', 'Foulness'],
        oblivion: ['Oblivion Damage', 'Decrease Health'], damage: ['Weapon Damage', 'Weapon Damage'], weakening: ['Weakening', 'Weakening'], crusher: ['Crusher', 'Crushing'], hardening: ['Hardening', 'Hardening'],
        'absorb magicka': ['Absorb Magicka', 'Absorb Magicka'], 'absorb stamina': ['Absorb Stamina', 'Absorb Stamina'], 'absorb health': ['Absorb Health', 'Absorb Health'], prismatic: ['Prismatic Onslaught', 'Prismatic Onslaught'],
    },
    jewelry: {
        damage: ['Weapon and Spell Damage', 'Increase Physical Harm'], cost: ['Reduce Cost', null], 'magicka recovery': ['Magicka Recovery', 'Magicka Recovery'], 'stamina recovery': ['Stamina Recovery', 'Stamina Recovery'],
        'health recovery': ['Health Recovery', 'Health Recovery'], 'prismatic recovery': ['Prismatic Recovery', 'Prismatic Recovery'],
        bash: ['Bash and block', null], potion: ['Potions', null], resist: ['Resistance', null],
    },
};

const clean = text => String(text || '').replace(/\|c[0-9a-f]{6}|\|r/gi, '').replace(/\s+/g, ' ').trim().toLowerCase();
/** The one answer that fits, or null when several do. */
const single = found => (found.length === 1 ? found[0] : null);

function kindOf(type, text) {
    const words = clean(text);
    const pools = ['magicka', 'health', 'stamina'].filter(pool => words.includes(pool));
    if (type === 'armor') {
        if (/damage|recovery|cost|resist/.test(words)) return null;
        return pools.length === 3 || (words.includes('prismatic') && !pools.length) ? 'prismatic' : single(pools);
    }
    if (type === 'weapon') {
        if (/prismatic|onslaught/.test(words)) return 'prismatic';
        if (/absorb|restore/.test(words)) return pools.length === 3 ? 'prismatic' : pools.length === 1 ? `absorb ${pools[0]}` : null;
        if (/harden|shield/.test(words)) return 'hardening';
        if (/crush|reduc.*(armor|resist)/.test(words)) return 'crusher';
        if (/weaken|reduc.*damage/.test(words)) return 'weakening';
        if (/oblivion|decrease health/.test(words)) return 'oblivion';
        const found = [['flame', /flame|fire/], ['frost', /frost|cold/], ['shock', /shock/], ['poison', /poison/], ['disease', /disease|foul/], ['damage', /berserker|weapon damage|spell damage|weapon and spell/]]
            .filter(([, sign]) => sign.test(words)).map(([kind]) => kind);
        return single(found);
    }
    if (/bash|block/.test(words)) return 'bash';
    if (/potion/.test(words)) return 'potion';
    if (/cost/.test(words)) return 'cost';
    if (/resist/.test(words)) return 'resist';
    // These also add a little recovery, so they come first.
    if (/weapon|spell|(physical|magical) harm/.test(words)) return 'damage';
    if (!words.includes('recovery')) return null;
    return pools.length === 3 || words.includes('prismatic') ? 'prismatic recovery' : pools.length === 1 ? `${pools[0]} recovery` : null;
}

function typeOf(target) {
    const slot = BUILD_SLOTS[target.slot_id] || '';
    if (/^(neck|ring\d)$/.test(slot)) return 'jewelry';
    if (!/^(main|off|back-main|back-off)$/.test(slot)) return slot && 'armor';
    // A shield takes the same enchantments as armor.
    return /shield/i.test(target.item_type || target.weapon_type || '') ? 'armor' : 'weapon';
}

/** The enchantment a worn piece still needs: { wanted, glyph }, or null when it has it or it isn't clear. */
function neededEnchantment(target, worn, recorded) {
    const type = typeOf(target);
    const wanted = type && kindOf(type, target.enchantment);
    if (!wanted) return null;
    const has = clean(worn.enchantment_description) ? kindOf(type, worn.enchantment_description) : recorded && 'none';
    if (!has || has === wanted) return null;
    let [name, glyph] = KINDS[type][wanted];
    if (type === 'jewelry' && wanted === 'damage' && /spell|magical/.test(clean(target.enchantment)) && !/weapon|physical/.test(clean(target.enchantment))) glyph = 'Increase Magical Harm';
    return { wanted: name, glyph: glyph && `Glyph of ${glyph}` };
}

/** The glyphs a character needs for the pieces it already wears, each with the slots and the cheapest offer. */
function glyphsNeeded(diffs, options) {
    // Gear saved before the addon recorded enchantments has none at all, which says nothing.
    const recorded = diffs.some(diff => clean(diff.equipped_item?.enchantment_description));
    return glyphsFor(diffs.filter(diff => diff.status === 'matched')
        .map(diff => ({ slot_id: diff.slot_id, needed: neededEnchantment(diff.target_item, diff.equipped_item, recorded) })), options);
}

/** The glyphs for pieces still to get. Listings don't say what a piece is enchanted with, so each one counts. */
function glyphsToAdd(pieces, options) {
    return glyphsFor(pieces.map(({ target_item: target }) => ({ slot_id: target.slot_id, needed: neededEnchantment(target, {}, true) })), options);
}

function glyphsFor(pieces, { dbAll, server, level }) {
    const glyphs = new Map();
    for (const { slot_id, needed } of pieces) {
        if (!needed) continue;
        const name = needed.glyph ? `${level >= 50 ? 'Truly Superb ' : ''}${needed.glyph}` : needed.wanted;
        const glyph = glyphs.get(name) || { name, wanted: needed.wanted, slots: [], offer: null };
        glyph.slots.push(slot_id);
        glyphs.set(name, glyph);
    }
    return addOffers([...glyphs.values()], { dbAll, server });
}

/** Adds the cheapest offer to each { name }, found by the item's exact name. */
async function addOffers(entries, { dbAll, server }) {
    if (!entries.length) return [];
    // The catalog can end a name with a grammar mark, such as "^n".
    const names = JSON.stringify(entries.map(({ name }) => name.toLowerCase()));
    const plain = "LOWER(CASE WHEN instr(name, '^') > 0 THEN substr(name, 1, instr(name, '^') - 1) ELSE name END)";
    const items = await dbAll(`SELECT game_item_id, ${plain} AS name FROM items WHERE game_item_id IN (SELECT game_item_id FROM listing_names) AND ${plain} IN (SELECT value FROM json_each(?))`, [names]);
    if (items.length) {
        const ids = JSON.stringify(items.map(item => item.game_item_id));
        // With MIN, SQLite takes the other columns from the cheapest row.
        const offers = await dbAll(`WITH best AS (
                SELECT o.id, o.game_item_id, o.location, MIN(o.price) AS price FROM (${offersSql(server, 'SELECT value FROM json_each(?)')}) o GROUP BY o.game_item_id
            ) SELECT best.game_item_id, best.price, best.location, COALESCE(n.guild_name, l.guild_name) AS guild_name FROM best
            LEFT JOIN native_listing_observations n ON n.id = -best.id LEFT JOIN guild_trader_listings l ON l.id = best.id ORDER BY best.price`, [ids, ids]);
        const nameOf = new Map(items.map(item => [item.game_item_id, item.name]));
        for (const entry of entries) entry.offer = offers.find(offer => nameOf.get(offer.game_item_id) === entry.name.toLowerCase()) || null;
    }
    return entries;
}

module.exports = { addOffers, glyphsNeeded, glyphsToAdd, kindOf, neededEnchantment };
