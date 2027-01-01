import { cleanEsoText, renderEsoFormattedText } from "@/lib/utils";
import { TRAIT_NAMES, traitEffect } from "@/lib/traits";

const QUALITY = ["", "Normal", "Fine", "Superior", "Epic", "Legendary"];

export function gearQuality(item) {
  // The item link also carries the quality, for records saved without one.
  const value = [item.quality, item.item_link?.split(":")[5]].map(Number).find(number => QUALITY[number]) || 0;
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

/** What an item does, as [label, value] pairs. */
export function gearFacts(item) {
  const trait = gearTrait(item);
  const effect = item.trait_description ? renderEsoFormattedText(item.trait_description) : traitEffect(trait);
  return [
    trait && effect && [trait, effect],
    item.enchantment_description && ["Enchantment", renderEsoFormattedText(item.enchantment_description)],
    item.enchantment && ["Enchantment", item.enchantment],
    item.armor_rating > 0 && ["Armor", item.armor_rating.toLocaleString()],
    item.weapon_power > 0 && ["Weapon damage", item.weapon_power.toLocaleString()],
    item.source_location && ["Source", item.source_location],
  ].filter(Boolean);
}
