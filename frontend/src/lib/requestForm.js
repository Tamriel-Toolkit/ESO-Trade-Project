import { TRAITS } from "@/lib/buildDraft";
import { TRAIT_NAMES } from "@/lib/traits";

export const STYLES = ["Any Style", "Breton", "Redguard", "Orc", "High Elf", "Wood Elf", "Khajiit", "Nord", "Dark Elf", "Argonian", "Imperial", "Ancient Elf", "Barbaric", "Primal", "Daedric",
  "Dwemer", "Glass", "Xivkyn", "Mercenary", "Dremora", "Outlaw", "Minotaur", "Order of the Hour", "Ancestral High Elf", "Ancestral Nord", "Ancestral Orc"];
export const LEVELS = { CP160: "CP 160", CP150: "CP 150", LVL50: "Level 50", LVL1: "Below level 50" };
const LEVEL_VALUES = { CP160: [50, 160], CP150: [50, 150], LVL50: [50, 0], LVL1: [1, 0] };

/** armor, weapon or jewelry; empty for anything that isn't gear. A shield takes the traits of armor. */
export function gearKind({ category = "", subcategory = "", item_type = "" }) {
  const text = `${category} ${item_type}`.toLowerCase();
  if (/\bshield\b/i.test(subcategory) && /weapon|armor|apparel/.test(text)) return "armor";
  if (text.includes("weapon")) return "weapon";
  if (/jewelry/.test(text) || /\b(ring|necklace)\b/i.test(subcategory)) return "jewelry";
  return /armor|apparel/.test(text) ? "armor" : "";
}

/** Each trait of a piece is an item of its own, so one name comes back many times. */
export function groupItems(rows) {
  const groups = new Map();
  for (const row of rows) {
    const set = row.set_name || row.metadata?.set?.name || "";
    const key = [row.name, set, row.subcategory].join("|");
    if (!groups.has(key)) groups.set(key, { ...row, set, kind: gearKind(row), byTrait: {} });
    const trait = TRAIT_NAMES[row.metadata?.trait_id];
    if (trait) groups.get(key).byTrait[trait] ??= row.game_item_id;
  }
  return [...groups.values()];
}

export function startingChoices(item) {
  return {
    set: item.set, trait: item.kind ? TRAITS[item.kind][0] : "", style: STYLES[0], level: "CP160",
    quality: item.kind ? 4 : item.rarity || 1, quantity: item.category === "Materials" ? "8" : "1",
  };
}

export const itemId = (item, choices) => item.byTrait[choices.trait] || item.game_item_id;

/** A new request with the item already chosen. */
export function requestUrl({ item_name, trait_name, quality }, server) {
  const params = new URLSearchParams({ server, item: item_name });
  if (trait_name) params.set("trait", trait_name);
  if (quality) params.set("quality", quality);
  return `/requests/new?${params}`;
}

/** A crafter is only needed for a set or a style the item doesn't come with. Otherwise anyone who has one can sell it. */
const needsCrafter = (item, { style }) => Boolean(item.kind) && !(item.set && (item.kind === "jewelry" || style === STYLES[0]));

/** What the server stores. */
export function requestPayload({ item, choices, server, offer, handle, note }) {
  const gear = Boolean(item.kind);
  const [level_req, cp_req] = gear ? LEVEL_VALUES[choices.level] : LEVEL_VALUES.CP160;
  return {
    request_type: needsCrafter(item, choices) ? "CRAFTING" : "WTB", server, buyer_display_handle: handle.trim(), game_item_id: itemId(item, choices), item_name: item.name,
    category: item.category, subcategory: item.subcategory, quantity: gear ? 1 : Number(choices.quantity), quality: Number(choices.quality),
    trait_name: gear ? choices.trait : null, style_name: gear ? choices.style : null, set_name: (gear && choices.set) || null, level_req, cp_req,
    offered_gold_price: Number(offer), delivery_notes: note.trim(),
  };
}
