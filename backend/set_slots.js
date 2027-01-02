// Which slots a set has pieces for, so a build can't ask for boots that don't exist.
const { BUILD_SLOTS } = require('./build_gear');

const SLOT_OF = { 1: 'head', 4: 'shoulders', 3: 'chest', 13: 'hands', 8: 'waist', 9: 'legs', 10: 'feet', 2: 'neck', 12: 'ring' };
const WEIGHT_OF = { 1: 'Light', 2: 'Medium', 3: 'Heavy' };
const WEAPON_OF = { 11: 'Dagger', 3: 'Sword', 1: 'Axe', 2: 'Mace', 14: 'Shield', 4: 'Greatsword', 5: 'Battleaxe', 6: 'Maul', 8: 'Bow',
    12: 'Inferno Staff', 15: 'Lightning Staff', 13: 'Ice Staff', 9: 'Restoration Staff' };
const SLOTS = Object.values(SLOT_OF);
const WEAPONS = Object.values(WEAPON_OF);
const FRESH_MS = 3600000; // The catalog only changes when it is imported.
// A set with a five-piece bonus covers most of the body. Fewer known kinds than this is a gap in the catalog, not in the set.
const KNOWN_WELL = 10;

const plain = name => String(name || '').replace(/^Perfected\s+/i, '').trim().toLowerCase();
const inOrder = (all, found) => all.filter(one => found.has(one));

/** What a set is limited to, or null when it can go anywhere or too little is known. `known` is from the catalog. */
function limitsOf(set, known, arenaWeapons) {
    const five = (set.bonuses || []).some(bonus => bonus.startsWith('(5'));
    if (known && (!five || known.slots.size + known.weapons.size >= KNOWN_WELL)) {
        const only = { slots: inOrder(SLOTS, known.slots), weapons: inOrder(WEAPONS, known.weapons) };
        return only.slots.length === SLOTS.length && only.weapons.length === WEAPONS.length ? null : only;
    }
    if (set.category === 'Monster') return { slots: ['head', 'shoulders'], weapons: [] };
    if (set.category === 'Mythic') return { slots: SLOTS, weapons: [] };
    if (arenaWeapons.has(plain(set.name))) return { slots: [], weapons: WEAPONS };
    return null;
}

/** Returns a function that gives each set by lowercase name: { only, weights }. */
function setSlots({ dbAll, sets }) {
    const arenaWeapons = new Set(sets.filter(set => set.category === 'Arena / Special' && /^Perfected /.test(set.name)).map(set => plain(set.name)));
    let kept = null;
    async function read() {
        const raw = path => `CAST(json_extract(metadata, '$.raw.${path}') AS INTEGER)`;
        const rows = await dbAll(`SELECT DISTINCT json_extract(metadata, '$.set.name') AS name, ${raw('equip_type')} AS equip, ${raw('armor_type')} AS armor, ${raw('weapon_type')} AS weapon
            FROM items WHERE json_valid(metadata) AND json_extract(metadata, '$.set.name') <> ''`);
        const known = new Map();
        for (const { name, equip, armor, weapon } of rows) {
            const key = plain(name);
            const found = known.get(key) || { slots: new Set(), weapons: new Set(), weights: new Set() };
            if (WEAPON_OF[weapon]) found.weapons.add(WEAPON_OF[weapon]);
            else if (SLOT_OF[equip]) {
                found.slots.add(SLOT_OF[equip]);
                if (WEIGHT_OF[armor]) found.weights.add(WEIGHT_OF[armor]);
            }
            if (found.slots.size || found.weapons.size) known.set(key, found);
        }
        return new Map(sets.map(set => {
            const found = known.get(plain(set.name));
            const only = limitsOf(set, found, arenaWeapons);
            return [set.name.toLowerCase(), { only, weights: only && found?.weights.size ? inOrder(Object.values(WEIGHT_OF), found.weights) : null }];
        }));
    }
    return async () => {
        if (!kept || Date.now() - kept.at > FRESH_MS) {
            const reading = { at: Date.now(), sets: read() };
            kept = reading;
            reading.sets.catch(() => { if (kept === reading) kept = null; });
        }
        return kept.sets;
    };
}

/** What is wrong with the piece, if its set has nothing like it. */
function pieceProblem(item, limits) {
    const only = limits.get(String(item.set_name || '').trim().toLowerCase())?.only;
    const slot = BUILD_SLOTS[item.slot_id];
    if (!only || !slot) return null;
    const weapon = /^(main|off|back-main|back-off)$/.test(slot);
    if (!weapon) return only.slots.includes(slot.replace(/\d$/, '')) ? null : `${item.set_name} has no piece for this slot: ${item.slot_name || slot}.`;
    if (!only.weapons.length) return `${item.set_name} has no weapons.`;
    return !WEAPONS.includes(item.weapon_type) || only.weapons.includes(item.weapon_type) ? null : `${item.set_name} has no ${item.weapon_type.toLowerCase()}.`;
}

module.exports = { pieceProblem, setSlots };
