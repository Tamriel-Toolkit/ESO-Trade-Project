import { useLayoutEffect, useRef } from "react";

// Item art moves from where it was pressed to where it opens, so it's clear that both are the same item.
const ART = ".item-slot, .market-art";
const ROW = "tr, li, label, .market-dialog, .item-slot, .market-art";
const LATEST = 3000; // A page that takes longer than this has lost the connection.
let pressed = null;

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const pictureOf = element => element?.querySelector("img")?.src;
const onScreen = ({ top, bottom, width }) => width > 0 && bottom > 0 && top < window.innerHeight;

/** Remembers the art of the row that was pressed. Returns a function that stops. */
export function watchPressedArt() {
  const press = ({ target }) => {
    const row = target.closest?.(ROW);
    const art = row && (row.matches(ART) ? row : row.querySelector(ART));
    pressed = pictureOf(art) ? { art, picture: pictureOf(art), from: art.getBoundingClientRect(), at: performance.now() } : null;
  };
  document.addEventListener("click", press, true);
  return () => document.removeEventListener("click", press, true);
}

/** Moves a copy of `art` between two places. The copy lies above everything, and can't be pressed. */
function fly(art, from, to, time, done) {
  const copy = art.cloneNode(true), { style } = copy, look = getComputedStyle(art), picture = getComputedStyle(art.querySelector("img"));
  copy.classList.add("is-flying");
  delete copy.dataset.pointed;
  style.visibility = "";
  style.setProperty("--edge", look.borderTopColor);
  Object.assign(style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`, borderColor: look.borderTopColor });
  Object.assign(copy.querySelector("img").style, { width: picture.width, height: picture.height });
  document.body.append(copy);
  copy.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` }, { transform: "none" }], { duration: time, easing: "cubic-bezier(.3, .1, .2, 1)" })
    .finished.catch(() => {}).then(() => { copy.remove(); done?.(); });
}

/** Sends a copy of `art` into `slot`, which lights up when it lands. Both stay where they are. */
export function sendArt(art, slot) {
  if (!slot?.animate || calm() || !pictureOf(art) || !pictureOf(slot)) return;
  const [from, to] = [art.getBoundingClientRect(), slot.getBoundingClientRect()];
  if (!onScreen(from) || !onScreen(to)) return;
  fly(slot, from, to, 420, () => {
    const edge = getComputedStyle(slot).borderTopColor;
    slot.animate([{ boxShadow: `inset 0 0 0 28px ${edge}` }, { boxShadow: `inset 0 0 0 0 ${edge}` }], { duration: 450, easing: "ease-out" });
  });
}

/** Put the returned ref on the picture of large art. With `back`, the art returns to its row when it closes. */
export function useArtFlight(active, back) {
  const picture = useRef(null);
  useLayoutEffect(() => {
    const art = active && picture.current?.parentElement;
    if (!art?.animate || calm()) return undefined;
    const source = pressed?.picture === pictureOf(art) && performance.now() - pressed.at < LATEST ? pressed : null;
    pressed = null;
    if (!source || !onScreen(source.from)) return undefined;
    const started = performance.now();
    const to = art.getBoundingClientRect();
    // A window that is still rising into place is a little lower than where it ends.
    const rising = art.closest(".market-dialog");
    const lower = rising ? new DOMMatrix(getComputedStyle(rising).transform).m42 : 0;
    if (onScreen(to)) {
      art.style.visibility = "hidden";
      fly(art, source.from, { left: to.left, top: to.top - lower, width: to.width, height: to.height }, 360, () => { art.style.visibility = ""; });
    }
    return () => {
      if (!back || performance.now() - started < 200) return;
      const here = art.getBoundingClientRect();
      // Wait for the change to finish: when another page opens, the row is gone by then.
      queueMicrotask(() => {
        const home = source.art.getBoundingClientRect();
        if (!source.art.isConnected || !onScreen(here) || !onScreen(home)) return;
        source.art.style.visibility = "hidden";
        fly(source.art, here, home, 240, () => { source.art.style.visibility = ""; });
      });
    };
  }, []);
  return picture;
}
