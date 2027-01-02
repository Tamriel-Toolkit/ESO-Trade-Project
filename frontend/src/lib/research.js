const WEAPONS = ["axe", "mace", "sword", "battle axe", "battleaxe", "maul", "greatsword", "dagger"];
const LIGHT = ["robe", "jerkin", "robe & jerkin", "shoes", "gloves", "hat", "breeches", "epaulets", "sash"];

const ART = {
  axe: "1haxe_d", mace: "1hhammer_d", sword: "1hsword_d", "battle axe": "2haxe_d", battleaxe: "2haxe_d", maul: "2hhammer_d", greatsword: "2hsword_d", dagger: "dagger_d",
  cuirass: "heavy_chest_d", sabatons: "heavy_feet_d", gauntlets: "heavy_hands_d", helm: "heavy_head_d", greaves: "heavy_legs_d", pauldron: "heavy_shoulders_d", pauldrons: "heavy_shoulders_d", girdle: "heavy_waist_d",
  "robe & jerkin": "light_robe_d", robe: "light_robe_d", jerkin: "light_shirt_d", shoes: "light_feet_d", gloves: "light_hands_d", hat: "light_head_d", breeches: "light_legs_d", epaulets: "light_shoulders_d", sash: "light_waist_d",
  jack: "medium_chest_d", boots: "medium_feet_d", bracers: "medium_hands_d", helmet: "medium_head_d", guards: "medium_legs_d", "arm cops": "medium_shoulders_d", belt: "medium_waist_d",
  bow: "bow_d", "inferno staff": "staff_d", "ice staff": "staff_d", "lightning staff": "staff_d", "restoration staff": "staff_a", shield: "shield_d", necklace: "neck_a", ring: "ring_a",
};
/** The game's own art for a research line. */
export const lineArt = name => (ART[name.toLowerCase()] ? `gear_breton_${ART[name.toLowerCase()]}.png` : null);

export const countTraits = (lines, status) => lines.reduce((sum, line) => sum + line.traits.filter(trait => trait.research_status === status).length, 0);

/** Weapons, armor and jewelry have different traits, so each gets a grid of its own. */
export function groupLines(craft, lines) {
  const split = (names, first, second) => {
    const inFirst = line => names.includes(line.equipment_type.toLowerCase());
    return [[first, lines.filter(inFirst)], [second, lines.filter(line => !inFirst(line))]];
  };
  const groups = craft === "Blacksmithing" ? split(WEAPONS, "Weapons", "Heavy armor") : craft === "Clothier" ? split(LIGHT, "Light armor", "Medium armor")
    : craft === "Woodworking" ? split(["shield"], "Shields", "Bows and staves").reverse() : [["Jewelry", lines]];
  return groups.filter(([, items]) => items.length);
}

/** 1,621 becomes 1.6k, so seven prices fit beside each other on a phone. */
export function shortGold(value) {
  if (value < 1000) return String(Math.round(value));
  const [amount, unit] = value < 999500 ? [value / 1000, "k"] : [value / 1000000, "m"];
  return `${amount < 9.95 ? amount.toFixed(1).replace(/\.0$/, "") : Math.round(amount)}${unit}`;
}
export function shortTime(ends, now = Date.now()) {
  const hours = Math.ceil((ends - now) / 3600000);
  return hours <= 0 ? "done" : hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}
