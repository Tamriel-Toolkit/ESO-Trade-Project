// Trait names by the game's trait number.
export const TRAIT_NAMES = ["", "Powered", "Charged", "Precise", "Infused", "Defending", "Training", "Sharpened", "Decisive", "Intricate", "Ornate", "Sturdy", "Impenetrable", "Reinforced", "Well-Fitted", "Training", "Infused", "Invigorating", "Divines", "Ornate", "Intricate", "Healthy", "Arcane", "Robust", "Ornate", "Nirnhoned", "Nirnhoned", "Intricate", "Swift", "Harmony", "Triune", "Bloodthirsty", "Protective", "Infused", ...Array(3).fill(["Quickened", "Prolific", "Focused", "Shattering", "Aggressive", "Soothing", "Augmented", "Bolstered", "Vigorous"]).flat()];

const EFFECTS = {
  powered: "More healing done", charged: "Status effects happen more often", precise: "More critical chance", infused: "Stronger enchantment",
  defending: "More armor", training: "More experience from kills", sharpened: "More armor penetration", decisive: "A chance of extra Ultimate",
  sturdy: "Blocking costs less", impenetrable: "More critical resistance", reinforced: "More armor on this piece", "well-fitted": "Sprinting and dodging cost less",
  invigorating: "More Health, Magicka and Stamina recovery", divines: "Stronger Mundus Stone effect", nirnhoned: "More weapon damage, or more resistance on armor",
  arcane: "More Magicka", healthy: "More Health", robust: "More Stamina", triune: "More Health, Magicka and Stamina",
  bloodthirsty: "More damage to enemies below 90% Health", harmony: "Synergies give back Health, Magicka and Stamina", swift: "Faster movement", protective: "More resistance",
  intricate: "More Inspiration from deconstruction", ornate: "Sells for more to merchants",
  quickened: "Abilities recharge faster", prolific: "Ultimate charges faster", focused: "More critical chance", shattering: "More armor penetration", aggressive: "More damage",
  soothing: "More healing done", augmented: "Buffs and debuffs last longer", bolstered: "Less damage taken", vigorous: "More Health",
};
// Nirnhoned is one name for two traits, told apart by the number.
const BY_NUMBER = { 25: "More resistance", 26: "More damage with this weapon" };
/** What a trait does in plain words. Numbers are left out because they depend on the item's level and quality. */
export const traitEffect = (name, id) => BY_NUMBER[id] || EFFECTS[String(name || "").toLowerCase()] || "";
