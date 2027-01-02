// One rule for "is this the piece the build asks for", used by the comparison
// and the shopping list so they can never disagree.
const { TRAIT_NAME_TO_IDS, searchWords } = require('./marketplace_filters');

// Build slot numbers. Older builds use 10 or 11 for the second ring and 12 for the back bar.
const BUILD_SLOTS = { 0: 'head', 1: 'neck', 2: 'chest', 3: 'shoulders', 4: 'main', 5: 'off', 6: 'waist', 7: 'legs', 8: 'feet', 9: 'ring1', 10: 'ring2', 11: 'ring2', 12: 'back-main', 13: 'back-off', 16: 'hands', 20: 'back-main', 21: 'back-off' };
// The game numbers legs, feet and rings differently from builds.
const GAME_SLOTS = { ...BUILD_SLOTS, 8: 'legs', 9: 'feet', 11: 'ring', 12: 'ring' };
// Gear saved before the addon sent game slot numbers.
const OLD_SLOTS = { ...BUILD_SLOTS, 9: 'ring', 10: 'ring', 11: 'ring', 13: 'hands' };
const TYPE_SLOTS = { 9: 'legs', 10: 'feet', 12: 'ring', 13: 'hands' };

const EQUIP_TYPES = { head: 1, neck: 2, chest: 3, shoulders: 4, waist: 8, legs: 9, feet: 10, ring1: 12, ring2: 12, hands: 13 };
const ARMOR_TYPES = { light: 1, medium: 2, heavy: 3 };
const WEAPON_TYPES = {
    axe: [1], mace: [2], sword: [3], greatsword: [4], battleaxe: [5], 'battle axe': [5], maul: [6], bow: [8], dagger: [11], shield: [14],
    'restoration staff': [9], 'inferno staff': [12], 'ice staff': [13], 'lightning staff': [15], 'destruction staff': [12, 13, 15],
};

const plain = value => searchWords(value || '').join(' ').toLowerCase().replace(/\bperfected\b/g, '').replace(/\s+/g, ' ').trim();
const traitIds = name => TRAIT_NAME_TO_IDS[String(name || '').trim().toLowerCase()] || [];

function traitName(id) {
    const name = Object.keys(TRAIT_NAME_TO_IDS).find(key => TRAIT_NAME_TO_IDS[key].includes(Number(id)));
    return name ? name.replace(/(^|-)\w/g, letter => letter.toUpperCase()) : null;
}

/** What a build piece must be: slot, armor weight or weapon type. */
function requirement(target) {
    const slot = BUILD_SLOTS[target.slot_id];
    const type = String(target.item_type || '').trim().toLowerCase();
    if (EQUIP_TYPES[slot]) {
        const armor = !['neck', 'ring1', 'ring2'].includes(slot)
            && ARMOR_TYPES[String(target.armor_weight || /^(light|medium|heavy) armor$/.exec(type)?.[1] || '').toLowerCase()];
        return { equip: [EQUIP_TYPES[slot]], armor: armor || null, weapons: [] };
    }
    const weapon = String(target.weapon_type || type).toLowerCase().replace(/^(one|two)[- ]handed /, '');
    return { equip: slot?.endsWith('off') ? [5, 7] : [5, 6, 7, 14], armor: null, weapons: WEAPON_TYPES[weapon] || [] };
}

/** A perfected set has the same pieces under the plain name. */
const setToFind = target => String(target.set_name || '').replace(/^Perfected\s+/i, '').trim();

/** Whether a catalog item is for the slot, armor weight and weapon type a build piece asks for. */
function fitsSlot(target, item) {
    const need = requirement(target);
    return need.equip.includes(item.equip_type)
        && (!need.armor || item.armor_type === need.armor) && (!need.weapons.length || need.weapons.includes(item.weapon_type));
}

/** The same rule as matchingItems, for an item already read. `item.set_name` is lowercase. */
const matchesPiece = (target, item) => item.game_item_id === target.game_item_id
    || (item.set_name === setToFind(target).toLowerCase() && fitsSlot(target, item));

/** SQL that picks catalog items matching a build piece. Uses the items alias "i". */
function matchingItems(target) {
    const set = setToFind(target);
    const need = requirement(target);
    const raw = path => `CAST(json_extract(i.metadata, '$.raw.${path}') AS INTEGER)`;
    const checks = [`${raw('equip_type')} IN (${need.equip.join(', ')})`];
    if (need.armor) checks.push(`${raw('armor_type')} = ${need.armor}`);
    if (need.weapons.length) checks.push(`${raw('weapon_type')} IN (${need.weapons.join(', ')})`);
    return {
        sql: `SELECT i.game_item_id FROM items i WHERE i.game_item_id IN (SELECT game_item_id FROM listing_names)
              AND (i.game_item_id = ? OR (json_valid(i.metadata)
                   AND COALESCE(NULLIF(TRIM(i.set_name), ''), json_extract(i.metadata, '$.set.name')) = ? COLLATE NOCASE
                   AND ${checks.join(' AND ')}))`,
        params: [target.game_item_id || -1, set],
    };
}

/** The level in an item link, |H1:item:id:subtype:level:..., or null. */
const linkLevel = link => Number(/^\|H\d:item:\d+:\d+:(\d+)/.exec(link || '')?.[1]) || null;

function pieceStatus(target, equipped) {
    if (!equipped || equipped.outgrown) return 'missing';
    const [wantedSet, wornSet] = [plain(target.set_name), plain(equipped.set_name)];
    const sameItem = wantedSet && wornSet ? wantedSet === wornSet : plain(target.item_name) === plain(equipped.item_name);
    if (!sameItem) return 'missing';
    const need = requirement(target);
    if (need.armor && equipped.armor_type > 0 && equipped.armor_type !== need.armor) return 'missing';
    if (need.weapons.length && equipped.weapon_type > 0 && !need.weapons.includes(equipped.weapon_type)) return 'missing';
    const sameTrait = !target.trait_name || (equipped.trait_name
        ? plain(target.trait_name) === plain(equipped.trait_name)
        : traitIds(target.trait_name).includes(equipped.trait_id));
    return sameTrait ? 'matched' : 'trait_mismatch';
}

function wornBySlot(gear) {
    const slots = gear.some(row => row.slot_id === 7 || row.slot_id === 10) ? OLD_SLOTS : GAME_SLOTS;
    const worn = {};
    const rings = [];
    // Newest first, so a leftover row from an older upload never wins.
    for (const row of [...gear].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || a.slot_id - b.slot_id)) {
        const slot = (row.slot_id >= 7 && row.slot_id <= 13 && TYPE_SLOTS[row.equip_type])
            || (row.slot_id === 12 && row.weapon_type > 0 && 'back-main') || slots[row.slot_id];
        if (slot === 'ring') rings.push(row);
        else if (slot && !worn[slot]) worn[slot] = row;
    }
    [worn.ring1, worn.ring2] = rings.slice(0, 2).sort((a, b) => a.slot_id - b.slot_id);
    return worn;
}

const SLOT_NAMES = [['head', 'Head'], ['shoulders', 'Shoulders'], ['chest', 'Chest'], ['hands', 'Hands'], ['waist', 'Waist'], ['legs', 'Legs'], ['feet', 'Feet'],
    ['neck', 'Necklace'], ['ring1', 'Ring 1'], ['ring2', 'Ring 2'], ['main', 'Front bar'], ['off', 'Front bar, off hand'], ['back-main', 'Back bar'], ['back-off', 'Back bar, off hand']];

/** Every slot in display order with the piece worn there, or null. */
function gearSlots(gear) {
    const worn = wornBySlot(gear);
    return SLOT_NAMES.map(([slot, name]) => ({ slot, name, item: worn[slot] || null }));
}

// Rings and weapons can be worn in another slot than the build says: rings either way, weapons in either hand and on either bar.
const swap = (a, b) => worn => ({ ...worn, [a]: worn[b], [b]: worn[a] });
const swapBars = worn => swap('main', 'back-main')(swap('off', 'back-off')(worn));
const RING_ORDERS = [worn => worn, swap('ring1', 'ring2')];
const WEAPON_ORDERS = [worn => worn, swapBars].flatMap(bars => [worn => worn, swap('main', 'off')].flatMap(front =>
    [worn => worn, swap('back-main', 'back-off')].map(back => worn => back(front(bars(worn))))));
const WEAPON_BARS = { main: 'front', off: 'front', 'back-main': 'back', 'back-off': 'back' };

/** Compares each build piece with what the character wears, in the order that matches best. */
function compareGear(buildItems, gear) {
    // At level 50, a piece from a lower level has to be replaced.
    const worn = wornBySlot(gear.map(row => {
        const level = linkLevel(row.item_link);
        return row.character_level >= 50 && level && level < 50 ? { ...row, outgrown: level } : row;
    }));
    const slotOf = target => BUILD_SLOTS[target.slot_id];
    const bestOrder = (orders, targets) => {
        let best = null, most = -1;
        for (const order of targets.length ? orders : []) {
            const arranged = order(worn);
            const score = targets.reduce((sum, target) => sum + { matched: 100, trait_mismatch: 1, missing: 0 }[pieceStatus(target, arranged[slotOf(target)])], 0);
            if (score > most) [best, most] = [arranged, score]; // As worn comes first, so it wins a tie.
        }
        return best || worn;
    };
    const weapons = bestOrder(WEAPON_ORDERS, buildItems.filter(target => WEAPON_BARS[slotOf(target)]));
    const others = bestOrder(RING_ORDERS, buildItems.filter(target => /^ring/.test(slotOf(target))));
    const barOf = new Map(Object.entries(WEAPON_BARS).filter(([slot]) => worn[slot]).map(([slot, bar]) => [worn[slot], bar]));
    return buildItems.map(target => {
        const slot = slotOf(target);
        const equipped = (WEAPON_BARS[slot] ? weapons : others)[slot] || null;
        const status = pieceStatus(target, equipped);
        return { slot_id: target.slot_id, slot_name: target.slot_name, target_item: target, equipped_item: equipped, status,
            ...(status !== 'missing' && WEAPON_BARS[slot] && barOf.get(equipped) !== WEAPON_BARS[slot] && { other_bar: true }) };
    });
}

/** SQL: whether a character can use an offer `o`. At level 50 lower gear is of no use, before that higher gear can't be worn. */
function usableLevel(level) {
    if (level && level < 50) return `o.level <= ${Number(level)}`;
    return '(o.level >= 50 OR (o.id > 0 AND o.level <= 1))'; // Listings from before the addon sent levels were all saved as level 1.
}

const CHARACTER_GEAR_SQL = `
    SELECT cg.*, (SELECT level FROM characters WHERE id = cg.character_id) AS character_level, COALESCE(NULLIF(cg.set_name, ''), i.set_name, json_extract(i.metadata, '$.set.name')) AS set_name,
        CAST(json_extract(i.metadata, '$.raw.equip_type') AS INTEGER) AS equip_type,
        CAST(json_extract(i.metadata, '$.raw.armor_type') AS INTEGER) AS armor_type,
        CAST(json_extract(i.metadata, '$.raw.weapon_type') AS INTEGER) AS weapon_type
    FROM character_gear cg LEFT JOIN items i ON i.game_item_id = cg.game_item_id AND json_valid(i.metadata)
    WHERE cg.character_id = ?`;

/** The most pieces of each set worn at once, as [name, count], most first. A two-handed weapon counts twice. */
function setPieces(items) {
    const sets = {};
    for (const item of items) {
        if (!item.set_name) continue;
        const slot = BUILD_SLOTS[item.slot_id] || '';
        const set = sets[item.set_name] ||= { front: 0, back: 0 };
        const weapon = ['main', 'off', 'back-main', 'back-off'].includes(slot);
        const pieces = weapon && /two[- ]handed|staff|bow|greatsword|battle ?axe|maul/i.test(`${item.item_type} ${item.weapon_type}`) ? 2 : 1;
        if (!slot.startsWith('back')) set.front += pieces;
        if (!['main', 'off'].includes(slot)) set.back += pieces;
    }
    return Object.entries(sets).map(([name, { front, back }]) => [name, Math.max(front, back)]).sort((a, b) => b[1] - a[1]);
}

module.exports = { BUILD_SLOTS, CHARACTER_GEAR_SQL, compareGear, fitsSlot, gearSlots, matchesPiece, matchingItems, requirement, setPieces, setToFind, traitIds, traitName, usableLevel };
