import { cleanEsoText, renderEsoFormattedText } from "@/lib/utils";
import { TRAIT_NAMES, traitEffect } from "@/lib/traits";

const QUALITY = ["", "Normal", "Fine", "Superior", "Epic", "Legendary"];

export function gearQuality(item) {
  const value = QUALITY[item.quality] ? Number(item.quality) : 0;
  return { value, name: QUALITY[value] };
}

export function gearTrait(item) {
  const name = cleanEsoText(item.trait_name);
  return name && name !== "None" && name !== "0" ? name : TRAIT_NAMES[item.trait_id] || "";
}

/** Pieces of each set worn with the front bar and with the back bar. Two-handed weapons count twice. */
export function countSets(slots) {
  const sets = new Map();
  for (const { slot, item } of slots) {
    const name = cleanEsoText(item?.set_name);
    if (!name) continue;
    const set = sets.get(name) || { name, front: 0, back: 0 };
    const pieces = item.equip_type === 6 ? 2 : 1;
    if (!slot.startsWith("back")) set.front += pieces;
    if (!["main", "off"].includes(slot)) set.back += pieces;
    sets.set(name, set);
  }
  return [...sets.values()].sort((a, b) => Math.max(b.front, b.back) - Math.max(a.front, a.back) || a.name.localeCompare(b.name));
}

// Build slots of the front and back bar. Older builds use 12 or 20 for the back bar.
const BARS = { 4: "main", 5: "off", 12: "back-main", 20: "back-main", 13: "back-off", 21: "back-off" };
const TWO_HANDED = /two[- ]handed|staff|bow|greatsword|battle ?axe|maul/i;

/** A build's sets as text and links: how many pieces count at once, and a note when the other bar has fewer. */
export function buildSets(items) {
  const slots = items.map(item => ({ slot: BARS[item.slot_id] || "worn",
    item: { set_name: item.set_name, equip_type: BARS[item.slot_id] && TWO_HANDED.test(`${item.item_type} ${item.weapon_type}`) ? 6 : 0 } }));
  const armed = bar => slots.some(({ slot }) => (bar === "back") === slot.startsWith("back") && slot !== "worn");
  const both = armed("front") && armed("back");
  return countSets(slots).map(({ name, front, back }) => {
    const [count, other, bar] = front >= back ? [front, back, "back"] : [back, front, "front"];
    return { name, count, note: both && other < count ? (other ? `${other} on the ${bar} bar` : `${bar === "back" ? "front" : "back"} bar only`) : "" };
  });
}

/** "(5 items) Adds Health" as its parts: how many pieces it takes, whether they must be perfected, and what it gives. */
export function parseBonus(text) {
  const [, pieces, perfected, gives] = text.match(/^\((\d+) (perfected )?items?\)\s*([^]*)$/) || [];
  return pieces ? { pieces: Number(pieces), perfected: Boolean(perfected), gives } : null;
}

/** Props that mark a value while someone points at an element or reaches it by keyboard, to pick out what belongs to it elsewhere on the page. */
export const marks = (value, mark) => ({ onMouseEnter: () => mark(value), onMouseLeave: () => mark(null), onFocus: () => mark(value), onBlur: () => mark(null) });

/** The level of a worn item from its link, |H1:item:id:subtype:level:..., when it is below 50. */
function lowLevel(item) {
  const level = Number(item.item_link?.split(":")[4]);
  return level > 0 && level < 50 ? level : 0;
}

/** What an item does, as [label, value] pairs. */
export function gearFacts(item) {
  const trait = gearTrait(item);
  const effect = item.trait_description ? renderEsoFormattedText(item.trait_description) : traitEffect(trait, item.trait_id);
  return [
    lowLevel(item) && ["Level", lowLevel(item)],
    trait && effect && [trait, effect],
    item.enchantment_description && ["Enchantment", renderEsoFormattedText(item.enchantment_description)],
    item.enchantment && ["Enchantment", item.enchantment],
    item.armor_rating > 0 && ["Armor", item.armor_rating.toLocaleString()],
    item.weapon_power > 0 && ["Weapon damage", item.weapon_power.toLocaleString()],
    item.source_location && ["Source", item.source_location],
  ].filter(Boolean);
}
