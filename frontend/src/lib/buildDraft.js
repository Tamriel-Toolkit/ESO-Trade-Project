import { cleanEsoText } from "@/lib/utils";
import { gearTrait } from "@/lib/gear";

const KEY = "eso-build-draft";

export const CLASSES = ["Arcanist", "Dragonknight", "Necromancer", "Nightblade", "Sorcerer", "Templar", "Warden", "All"];
export const ROLES = ["Magicka DPS", "Stamina DPS", "Tank", "Healer", "Solo / Arena", "PvP"];
export const WEIGHTS = ["Light", "Medium", "Heavy"];
export const WEAPONS = ["Dagger", "Sword", "Axe", "Mace", "Shield", "Greatsword", "Battleaxe", "Maul", "Bow", "Inferno Staff", "Lightning Staff", "Ice Staff", "Restoration Staff"];
export const TRAITS = {
  armor: ["Divines", "Infused", "Impenetrable", "Reinforced", "Sturdy", "Well-Fitted", "Invigorating", "Training", "Nirnhoned"],
  weapon: ["Precise", "Nirnhoned", "Charged", "Infused", "Sharpened", "Decisive", "Powered", "Defending", "Training"],
  jewelry: ["Bloodthirsty", "Infused", "Arcane", "Healthy", "Robust", "Triune", "Harmony", "Swift", "Protective"],
};
export const ENCHANTMENTS = {
  armor: ["Max Magicka", "Max Stamina", "Max Health", "Prismatic Defense"],
  weapon: ["Flame Damage", "Poison Damage", "Shock Damage", "Frost Damage", "Disease Damage", "Weapon Damage", "Absorb Magicka", "Absorb Stamina", "Crusher", "Weakening"],
  jewelry: ["Weapon Damage", "Spell Damage", "Magicka Recovery", "Stamina Recovery", "Health Recovery", "Reduce Cost"],
};
const TWO_HANDED = WEAPONS.slice(5);

// slot_name is what gets saved. `worn` is the same slot on a character.
export const SLOTS = [
  [0, "Head", "head", "armor"], [3, "Shoulders", "shoulders", "armor"], [2, "Chest", "chest", "armor"], [16, "Hands", "hands", "armor"],
  [6, "Waist", "waist", "armor"], [7, "Legs", "legs", "armor"], [8, "Feet", "feet", "armor"],
  [1, "Neck", "neck", "jewelry", "Necklace"], [9, "Ring 1", "ring1", "jewelry"], [11, "Ring 2", "ring2", "jewelry"],
  [4, "Main Hand 1", "main", "weapon", "Front bar"], [5, "Off Hand 1", "off", "weapon", "Front bar, off hand"],
  [12, "Main Hand 2", "back-main", "weapon", "Back bar"], [13, "Off Hand 2", "back-off", "weapon", "Back bar, off hand"],
].map(([slot_id, slot_name, worn, kind, label = slot_name]) => ({ slot_id, slot_name, worn, kind, label, pairedWith: { 5: 4, 13: 12 }[slot_id] }));

/** A saved slot name as people see it, such as "Front bar" for "Main Hand 1". */
export const slotLabel = name => SLOTS.find(slot => slot.slot_name === name)?.label || name;

export const EMPTY_DRAFT = { title: "", description: "", class: "Arcanist", role: "Magicka DPS", pieces: {} };

/** An off hand can't be used beside a two-handed weapon. */
export const isBlocked = (slot, pieces) => slot.pairedWith !== undefined && TWO_HANDED.includes(pieces[slot.pairedWith]?.weapon_type);

/** The weapons a slot can hold, and that the set has when one is given. */
export const weaponsFor = (slot, set) => (slot.pairedWith === undefined ? WEAPONS.filter(name => name !== "Shield") : WEAPONS.slice(0, 5)).filter(name => !set?.only || set.only.weapons.includes(name));

/** Other slots a set can go in at the same time: empty ones, and those with the set that is being replaced. */
export const moreSlots = (slot, pieces) => SLOTS.filter(other => other.slot_id !== slot.slot_id && !isBlocked(other, pieces)
  && (!pieces[other.slot_id] || pieces[other.slot_id].set_name === pieces[slot.slot_id]?.set_name));

/** Whether a set has a piece for a slot. `only` lists what it has, and is left out when that is everything or unknown. */
export const setFits = (set, slot) => !set.only || (slot.kind === "weapon" ? weaponsFor(slot, set).length > 0 : set.only.slots.includes(slot.worn.replace(/\d$/, "")));
/** The slots a set goes in when several are chosen. Only one mythic can be worn. */
export const slotsForSet = (set, slot, more) => [slot, ...(set.category === "Mythic" ? [] : more.filter(other => setFits(set, other)))];

/** Which traits and enchantments a piece takes. A shield is enchanted like armor. */
export const pieceKind = (slot, weapon) => (weapon === "Shield" ? "armor" : slot.kind);

/** The last other piece that takes the same traits. A shield is only asked when there is no armor, and the other way round. */
function similarPiece(slot, kind, pieces) {
  const others = [...SLOTS].reverse().filter(other => other.slot_id !== slot.slot_id && pieces[other.slot_id] && pieceKind(other, pieces[other.slot_id].weapon_type) === kind);
  return pieces[(others.find(other => other.kind === slot.kind) || others[0])?.slot_id] || {};
}

/** Another weapon in the slot. Going to or from a shield also needs a trait and enchantment that it can have. */
export function weaponChange(slot, piece, weapon, pieces) {
  const kind = pieceKind(slot, weapon);
  if (kind === pieceKind(slot, piece.weapon_type)) return { weapon_type: weapon };
  const like = similarPiece(slot, kind, pieces);
  return { weapon_type: weapon, trait_name: like.trait_name || TRAITS[kind][0], enchantment: like.enchantment ?? ENCHANTMENTS[kind][0] };
}

/** A new piece of a set, with the trait and enchantment of the last similar piece. */
export function newPiece(slot, set, pieces) {
  const old = pieces[slot.slot_id] || {};
  const weapon = slot.kind !== "weapon" ? undefined : weaponsFor(slot, set).includes(old.weapon_type) ? old.weapon_type : weaponsFor(slot, set)[0] || "Dagger";
  const kind = pieceKind(slot, weapon);
  const kept = pieceKind(slot, old.weapon_type) === kind ? old : {};
  const like = similarPiece(slot, kind, pieces);
  const weights = set.allowed_weights?.length ? set.allowed_weights : WEIGHTS;
  const weight = [old.armor_weight, like.armor_weight].find(value => weights.includes(value)) || weights[0];
  return {
    set_name: set.name, is_tradeable: set.is_tradeable, source_location: set.source, item_name: "", item_icon: set.icon_url, quality: old.quality || 4,
    trait_name: kept.trait_name || like.trait_name || TRAITS[kind][0], enchantment: kept.enchantment ?? like.enchantment ?? ENCHANTMENTS[kind][0],
    ...(slot.kind === "armor" ? { armor_weight: weight } : {}),
    ...(slot.kind === "weapon" ? { weapon_type: weapon } : {}),
  };
}

/** The pieces a character wears. Pieces without a set can't be part of a build and are counted instead. */
export function piecesFromCharacter(gear, sets) {
  const known = new Map(sets.map(set => [set.name.toLowerCase(), set]));
  const pieces = {};
  let left = 0;
  for (const slot of SLOTS) {
    const item = gear.find(row => row.slot === slot.worn)?.item;
    if (!item) continue;
    const set = known.get(cleanEsoText(item.set_name || "").replace(/^Perfected /, "").toLowerCase());
    if (!set) { left += 1; continue; }
    const weapon = { 1: "Axe", 2: "Mace", 3: "Sword", 4: "Greatsword", 5: "Battleaxe", 6: "Maul", 8: "Bow", 9: "Restoration Staff", 11: "Dagger", 12: "Inferno Staff", 13: "Ice Staff", 14: "Shield", 15: "Lightning Staff" }[item.weapon_type];
    const piece = newPiece(slot, set, {});
    pieces[slot.slot_id] = { ...piece, item_name: cleanEsoText(item.item_name), item_icon: item.item_icon || piece.item_icon, game_item_id: item.game_item_id, quality: item.quality || 4,
      trait_name: gearTrait(item) || piece.trait_name, enchantment: cleanEsoText(item.enchantment_description || "").slice(0, 120),
      ...(slot.kind === "armor" ? { armor_weight: WEIGHTS[item.item_metadata?.raw?.armor_type - 1] || piece.armor_weight } : {}),
      ...(slot.kind === "weapon" ? { weapon_type: weapon || piece.weapon_type } : {}) };
  }
  return { pieces, left };
}

/** A saved build as a draft. Examples name the weight and weapon only in the kind of item, such as "Two-Handed Greatsword". */
export function draftFromBuild(build) {
  const find = (names, text = "") => [...names].sort((a, b) => b.length - a.length).find(name => text.toLowerCase().replace("battle axe", "battleaxe").includes(name.toLowerCase()));
  const pieces = {};
  for (const slot of SLOTS) {
    const item = build.items.find(({ slot_id }) => slot_id === slot.slot_id);
    if (!item?.set_name) continue;
    pieces[slot.slot_id] = {
      set_name: item.set_name, is_tradeable: item.is_tradeable, source_location: item.source_location, item_name: item.item_name || "", item_icon: item.item_icon, quality: item.quality || 4,
      trait_name: item.trait_name || TRAITS[slot.kind][0], enchantment: !item.enchantment || item.enchantment === "None" ? "" : item.enchantment,
      ...(item.game_item_id ? { game_item_id: item.game_item_id } : {}),
      ...(slot.kind === "armor" ? { armor_weight: item.armor_weight || find(WEIGHTS, item.item_type) || "Medium" } : {}),
      ...(slot.kind === "weapon" ? { weapon_type: find(WEAPONS, item.item_type) || find(WEAPONS, item.item_name) || item.weapon_type || "Inferno Staff" } : {}),
    };
  }
  return { title: build.title, description: build.description || "", class: build.class, role: build.role, pieces };
}

/** Slots whose piece isn't the same any more, so what was ticked for it no longer counts. */
export const changedSlots = (before, after) => SLOTS.map(slot => slot.slot_id).filter(id =>
  ["set_name", "trait_name", "armor_weight", "weapon_type"].some(key => before[id]?.[key] !== after[id]?.[key]));

/** What the server stores. */
export function buildPayload(draft) {
  return {
    title: draft.title.trim(), description: draft.description.trim(), class: draft.class, role: draft.role,
    items: SLOTS.filter(slot => draft.pieces[slot.slot_id] && !isBlocked(slot, draft.pieces)).map(slot => {
      const piece = draft.pieces[slot.slot_id];
      return { slot_id: slot.slot_id, slot_name: slot.slot_name, ...piece, enchantment: piece.enchantment.trim() || "None",
        item_type: slot.kind === "armor" ? `${piece.armor_weight} Armor` : slot.kind === "weapon" ? piece.weapon_type : slot.slot_id === 1 ? "Necklace" : "Ring" };
    }),
  };
}

export const isEmpty = draft => !draft.title && !draft.description && !Object.keys(draft.pieces).length;

export function loadDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY));
    if (!draft || typeof draft.pieces !== "object" || !draft.pieces) return EMPTY_DRAFT;
    return { ...EMPTY_DRAFT, ...draft };
  } catch { return EMPTY_DRAFT; }
}
export function saveDraft(draft) {
  try {
    if (isEmpty(draft)) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(draft));
  } catch { /* Storage can be blocked. */ }
}
