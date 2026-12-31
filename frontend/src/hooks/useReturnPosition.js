import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const positions = new Map();

// Remembers where a list was when a row was opened, and goes back to that row
// once the same results are on screen again.
export function useReturnPosition(ready) {
  const { pathname, search } = useLocation();
  const key = pathname + search;
  useEffect(() => {
    const position = ready && positions.get(key);
    if (!position) return;
    positions.delete(key);
    window.scrollTo(0, position.y);
    document.getElementById(position.id)?.focus({ preventScroll: true });
  }, [ready, key]);
  return id => positions.set(key, { id, y: window.scrollY });
}
