// Trait names by the game's trait number.
export const TRAIT_NAMES = ["", "Powered", "Charged", "Precise", "Infused", "Defending", "Training", "Sharpened", "Decisive", "Intricate", "Ornate", "Sturdy", "Impenetrable", "Reinforced", "Well-Fitted", "Training", "Infused", "Invigorating", "Divines", "Ornate", "Intricate", "Healthy", "Arcane", "Robust", "Ornate", "Nirnhoned", "Nirnhoned", "Intricate", "Swift", "Harmony", "Triune", "Bloodthirsty", "Protective", "Infused", ...Array(3).fill(["Quickened", "Prolific", "Focused", "Shattering", "Aggressive", "Soothing", "Augmented", "Bolstered", "Vigorous"]).flat()];

const EFFECTS = {
  powered: "More healing done", charged: "Status effects happen more often", precise: "More critical chance", infused: "Stronger enchantment",
  defending: "More armor", training: "More experience from kills", sharpened: "More armor penetration", decisive: "A chance of extra Ultimate",
  sturdy: "Blocking costs less", impenetrable: "More critical resistance", reinforced: "More armor on this piece", "well-fitted": "Sprinting and dodging cost less",
  invigorating: "More Health, Magicka and Stamina recovery", divines: "Stronger Mundus Stone effect", nirnhoned: "More weapon damage, or more resistance on armor",
  arcane: "More Magicka", healthy: "More Health", robust: "More Stamina", triune: "More Health, Magicka and Stamina",
  bloodthirsty: "More damage to enemies on low Health", harmony: "Stronger synergies", swift: "Faster movement", protective: "More resistance",
};
export const traitEffect = name => EFFECTS[String(name || "").toLowerCase()] || "";
