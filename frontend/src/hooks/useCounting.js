import { useEffect, useRef, useState } from "react";

const TIME = 450;

/** The value to show while a number runs to its new amount. It starts on the amount itself. */
export function useCounting(value) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) { from.current = value; setShown(value); return undefined; }
    const began = performance.now();
    let frame = requestAnimationFrame(function step() {
      const part = Math.min(1, (performance.now() - began) / TIME);
      from.current = part < 1 ? Math.round(value + (start - value) * (1 - part) ** 3) : value;
      setShown(from.current);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}
