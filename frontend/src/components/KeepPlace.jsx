import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const LEAVE = ['wheel', 'touchstart', 'keydown', 'pointerdown'];

/** Goes to `top` once the page is long enough, and stays there while lists above it load. Ends when the person does anything. Returns a way to stop. */
function returnTo(top) {
  let settled;
  const go = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, Math.min(top, room));
    if (room >= top) settled ||= setTimeout(() => stop(), 1000);
  };
  const observer = new ResizeObserver(go);
  const timer = setTimeout(() => stop(), 5000);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
    clearTimeout(settled);
    for (const name of LEAVE) window.removeEventListener(name, stop);
  }
  for (const name of LEAVE) window.addEventListener(name, stop, { passive: true });
  observer.observe(document.body);
  return stop;
}

/** A new page opens at its top. Going back opens a page where it was left, also when its lists load late. */
export default function KeepPlace() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const places = useRef(new Map());
  const shown = useRef({ key, pathname });

  useEffect(() => {
    const save = () => places.current.set(shown.current.key, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    if (before.key === key) return undefined;
    shown.current = { key, pathname };
    if (before.pathname === pathname) return undefined;
    if (type === 'POP') return places.current.has(key) ? returnTo(places.current.get(key)) : undefined;
    window.scrollTo(0, 0);
    return undefined;
  }, [key, pathname, type]);
  return null;
}
