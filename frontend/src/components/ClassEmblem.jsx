import { classColor } from "@/lib/characters";

// Original drawings on a 48 by 48 grid. Shapes inside a shape are cut out of it.
const SHAPES = {
  Arcanist: "M24 13C19 9 12 8 4 9V37C12 36 19 37 24 41C29 37 36 36 44 37V9C36 8 29 9 24 13ZM23 17H25V36H23ZM9 15C13 15 16 16 19 17V20C16 19 13 18 9 18ZM9 22C13 22 16 23 19 24V27C16 26 13 25 9 25ZM34 15L39 22L34 29L29 22Z",
  Dragonknight: "M25 2C26 11 38 17 38 30C38 39 32 46 24 46C16 46 10 39 10 30C10 23 13 19 16 14C17 19 18 21 21 23C20 15 21 8 25 2ZM24 26C27 31 30 33 30 37C30 41 27 43 24 43C21 43 18 41 18 37C18 33 22 31 24 26Z",
  Necromancer: "M24 4C13 4 6 11 6 21C6 27 9 31 14 33V43H19V38H22V43H26V38H29V43H34V33C39 31 42 27 42 21C42 11 35 4 24 4ZM16 17A5 5 0 1 1 16 27A5 5 0 1 1 16 17ZM32 17A5 5 0 1 1 32 27A5 5 0 1 1 32 17ZM24 27L27 33H21Z",
  Nightblade: "M24 1A3.5 3.5 0 1 1 24 8A3.5 3.5 0 1 1 24 1ZM22 9H26V15H37L34 20H30L24 47L18 20H14L11 15H22ZM23.2 21V36L24 40L24.8 36V21Z",
  Sorcerer: "M29 2L9 27H21L16 46L39 19H26Z",
  Templar: "M24 15A9 9 0 1 1 24 33A9 9 0 1 1 24 15ZM24 1L27 12H21ZM24 47L21 36H27ZM1 24L12 21V27ZM47 24L36 27V21ZM8 8L17.5 13.5L13.5 17.5ZM40 8L34.5 17.5L30.5 13.5ZM8 40L13.5 30.5L17.5 34.5ZM40 40L30.5 34.5L34.5 30.5Z",
  Warden: "M24 23C31 23 38 31 38 37C38 43 32 44 24 41C16 44 10 43 10 37C10 31 17 23 24 23ZM8 15C11 15 13 18 13 22C13 25 11 27 9 27C6 27 4 24 4 20C4 17 6 15 8 15ZM18 5C21 5 23 9 23 13C23 17 21 19 18 19C15 19 13 16 13 12C13 8 15 5 18 5ZM30 5C33 5 35 8 35 12C35 16 33 19 30 19C27 19 25 17 25 13C25 9 27 5 30 5ZM40 15C42 15 44 17 44 20C44 24 42 27 39 27C37 27 35 25 35 22C35 18 37 15 40 15Z",
};

/** A class's mark. Always write the class name next to it. */
export default function ClassEmblem({ name }) {
  return SHAPES[name] ? <svg className="class-emblem" style={{ "--class": `var(--${classColor(name)})` }} viewBox="0 0 48 48" aria-hidden="true"><path fillRule="evenodd" d={SHAPES[name]} /></svg> : null;
}

/** The same mark, large and behind a class's page. It is decoration, so it says nothing to screen readers. */
export function ClassCrest({ name }) {
  return SHAPES[name] ? <svg key={name} className="class-crest" style={{ "--class": `var(--${classColor(name)})` }} viewBox="-1 -1 50 50" aria-hidden="true"><path fillRule="evenodd" d={SHAPES[name]} pathLength="1" /></svg> : null;
}
