import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const CONTROLS = 'button, a[href], input:not([type="hidden"]), select, textarea, summary';
const controls = part => [...part.querySelectorAll(CONTROLS)];
const usable = element => !element.disabled && !element.closest('[inert], [hidden], [aria-hidden="true"]');
const nowhere = () => !document.activeElement || document.activeElement === document.body;

/** Runs `step` after every change to the page until it returns true, for a few seconds at most. Returns a way to stop. */
function afterChanges(step) {
  const observer = new MutationObserver(() => { if (step()) stop(); });
  const timer = setTimeout(() => stop(), 5000);
  function stop() { observer.disconnect(); clearTimeout(timer); }
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'inert'] });
  return stop;
}

/**
 * Keeps the place of people who use a keyboard or screen reader when what they pressed disappears.
 * Mouse and touch are left alone: a click that comes from a key has no click count.
 */
export default function KeepFocus() {
  const { pathname } = useLocation();
  const opened = useRef(pathname);
  const placed = useRef(null);
  const stop = useRef(() => {});

  useEffect(() => {
    const onClick = event => {
      if (event.detail || nowhere()) return;
      const pressed = document.activeElement;
      // Its position in each part of the page around it, smallest part first.
      const around = [];
      for (let part = pressed.parentElement; part && part !== document.body; part = part.parentElement) around.push([part, controls(part).indexOf(pressed)]);
      stop.current();
      stop.current = afterChanges(() => {
        if (!nowhere()) return document.activeElement !== pressed;
        if (pressed.isConnected) { if (usable(pressed)) pressed.focus(); return false; }
        for (const [part, index] of around) {
          const left = part.isConnected ? controls(part).filter(usable) : [];
          if (!left.length) continue;
          placed.current = left[Math.min(Math.max(index, 0), left.length - 1)];
          placed.current.focus();
          return true;
        }
        return false;
      });
    };
    document.addEventListener('click', onClick, true);
    return () => { document.removeEventListener('click', onClick, true); stop.current(); };
  }, []);

  // A new page starts at its title, not at the menu. A page that puts the cursor in a field keeps it there.
  useEffect(() => {
    if (opened.current === pathname) return;
    opened.current = pathname;
    stop.current();
    const start = () => {
      if (!nowhere() && document.activeElement !== placed.current) return true;
      const title = document.querySelector('main h1');
      if (!title) return false;
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      return true;
    };
    if (!start()) stop.current = afterChanges(start);
  }, [pathname]);
  return null;
}
