import { useCallback, useLayoutEffect, useRef } from "react";

const rowsIn = list => [...(list?.querySelectorAll("[data-row]") || [])];

/**
 * Slides rows to their new places when a list is put in another order or a row leaves.
 * Put `list` on the list and `data-row` on each row, and call `remember` right before the change.
 */
export function useRegroup() {
  const list = useRef(null);
  const before = useRef(null);
  const remember = useCallback(() => {
    before.current = new Map(rowsIn(list.current).map(row => [row.dataset.row, row.getBoundingClientRect().top]));
  }, []);
  useLayoutEffect(() => {
    const old = before.current;
    before.current = null;
    if (!old || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    // Measured together before anything moves.
    for (const [row, moved] of rowsIn(list.current).map(row => [row, old.has(row.dataset.row) ? old.get(row.dataset.row) - row.getBoundingClientRect().top : null])) {
      if (moved === null) row.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      else if (moved) row.animate?.([{ transform: `translateY(${moved}px)`, backgroundColor: "var(--card)" }, { transform: "none", backgroundColor: "var(--card)" }], { duration: 320, easing: "cubic-bezier(.3, .1, .2, 1)" });
    }
  });
  return [list, remember];
}
