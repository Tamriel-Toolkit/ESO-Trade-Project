import { cleanEsoText } from "@/lib/utils";
import { TRAIT_NAMES } from "@/lib/traits";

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
