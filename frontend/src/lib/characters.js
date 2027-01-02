export const CLASSES = ["Arcanist", "Dragonknight", "Necromancer", "Nightblade", "Sorcerer", "Templar", "Warden"];
/** The color token of a class, such as "class-warden", or nothing for an unknown class. */
export const classColor = name => (CLASSES.includes(name) ? `class-${name.toLowerCase()}` : "");
export const ALLIANCES = { 1: "Aldmeri Dominion", 2: "Ebonheart Pact", 3: "Daggerfall Covenant" };

/** The database stores UTC times without saying so. */
export function utcDate(value) {
  if (!value) return null;
  const time = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? `${value.replace(" ", "T")}Z` : value);
  return Number.isNaN(time.getTime()) ? null : time;
}

export function characterFacts(character) {
  return [character.level && `Level ${character.level}`, character.class, ALLIANCES[character.alliance],
    character.master_crafter_unlocked && "Master Crafter"].filter(Boolean);
}
