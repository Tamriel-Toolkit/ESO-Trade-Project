import { useLayoutEffect, useRef } from "react";

/**
 * Slides the line under the chosen link or button (its ::after) over from the one before.
 * `chosen` is the selector, `value` what it depends on. Pass `place`, an object, when the row itself is replaced in between.
 */
export function useSlidingMark(chosen, value, place) {
  const row = useRef(null);
  const own = useRef({});
  useLayoutEffect(() => {
    const kept = place || own.current;
    const mark = row.current?.querySelector(chosen);
    const before = kept.mark;
    const now = mark && { middle: mark.offsetLeft + mark.offsetWidth / 2, width: mark.offsetWidth, line: mark.offsetTop };
    kept.mark = now;
    if (!before || !now || before.middle === now.middle || before.line !== now.line || !mark.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    mark.animate([{ transform: `translateX(${before.middle - now.middle}px) scaleX(${before.width / now.width})` }, { transform: "none" }],
      { duration: 320, easing: "cubic-bezier(.3, .1, .2, 1)", pseudoElement: "::after" });
  }, [chosen, value, place]);
  return row;
}
