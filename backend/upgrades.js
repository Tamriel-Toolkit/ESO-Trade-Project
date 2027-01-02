// Which materials raise a worn piece to the quality its build asks for.
const { requirement } = require('./build_gear');
const { addOffers } = require('./enchantments');

// What each craft uses for Superior, Epic and Legendary.
const MATERIALS = {
    Blacksmithing: ['Dwarven Oil', 'Grain Solvent', 'Tempering Alloy'],
    Clothing: ['Embroidery', 'Elegant Lining', 'Dreugh Wax'],
    Woodworking: ['Turpen', 'Mastic', 'Rosin'],
    Jewelry: ['Iridium Plating', 'Zircon Plating', 'Chromium Plating'],
};

function craftOf(target, worn) {
    const need = requirement(target);
    if (need.equip[0] === 2 || need.equip[0] === 12) return 'Jewelry';
    const weapon = worn.weapon_type || need.weapons[0];
    if (weapon) return [8, 9, 12, 13, 14, 15].includes(weapon) ? 'Woodworking' : 'Blacksmithing';
    const armor = worn.armor_type || need.armor;
    return armor ? (armor === 3 ? 'Blacksmithing' : 'Clothing') : null;
}

/** One entry per material, each with the slots it is for and the cheapest offer. */
async function materialsNeeded(diffs, { dbAll, server }) {
    const materials = new Map();
    for (const { slot_id, status, target_item: target, equipped_item: worn } of diffs) {
        // Gear uploaded without a quality is stored as Normal, so Normal can't be told apart from unknown.
        if (status !== 'matched' || !(worn.quality > 1) || !(target.quality > worn.quality)) continue;
        for (const name of MATERIALS[craftOf(target, worn)]?.slice(worn.quality - 2, target.quality - 2) || []) {
            if (!materials.has(name)) materials.set(name, { name, slots: [], offer: null });
            materials.get(name).slots.push(slot_id);
        }
    }
    return addOffers([...materials.values()], { dbAll, server });
}

/** The same for pieces still to buy. `quality` is what a material raises a piece to, because each listing starts from its own. */
function materialsToAdd(pieces, { dbAll, server }) {
    const materials = new Map();
    for (const { target_item: target } of pieces) {
        if (!target.is_tradeable) continue;
        for (const [index, name] of (MATERIALS[craftOf(target, {})] || []).entries()) {
            if (!(target.quality >= index + 3)) continue;
            if (!materials.has(name)) materials.set(name, { name, quality: index + 3, slots: [], offer: null });
            materials.get(name).slots.push(target.slot_id);
        }
    }
    return addOffers([...materials.values()], { dbAll, server });
}

module.exports = { materialsNeeded, materialsToAdd };
