import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

const positions = new Map();

// Remembers where a list was when a row was opened, and goes back to that row
// once the same results are on screen again.
export function useReturnPosition(ready) {
  const { pathname, search } = useLocation();
  const key = pathname + search;
  // Only a position saved before this page opened counts. One saved by a click
  // here is for the next visit, even if the click lands while the list loads.
  const [saved] = useState(() => positions.get(key));
  useEffect(() => {
    if (!ready || !saved || positions.get(key) !== saved) return;
    positions.delete(key);
    window.scrollTo(0, saved.y);
    document.getElementById(saved.id)?.focus({ preventScroll: true });
  }, [ready, key, saved]);
  return id => positions.set(key, { id, y: window.scrollY });
}
