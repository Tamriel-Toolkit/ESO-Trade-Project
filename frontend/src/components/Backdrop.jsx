import { useEffect, useRef, useSyncExternalStore } from "react";
import { useSettings } from "@/context/SettingsContext";
import { EFFECTS, playEffect } from "@/lib/classEffects";
import "@/styles/backdrop.css";

let tint = "";
const watchers = new Set();
function setTint(token) {
  const { style } = document.documentElement;
  if (token) style.setProperty("--tint", `var(--${token})`);
  else style.removeProperty("--tint");
  tint = token;
  watchers.forEach(tell => tell());
}
const watch = tell => { watchers.add(tell); return () => watchers.delete(tell); };
const lessMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)");
function watchMotion(tell) {
  lessMotion()?.addEventListener?.("change", tell);
  return () => lessMotion()?.removeEventListener?.("change", tell);
}

/** What belongs to a class: embers for a Dragonknight, leaves for a Warden. */
function ClassEffect({ name }) {
  const canvas = useRef(null);
  useEffect(() => playEffect(canvas.current, name), [name]);
  return <canvas ref={canvas} />;
}

/** The light and slow haze behind every page, and on a class's pages that class's own effect. */
export default function Backdrop() {
  const { backgroundMotion } = useSettings();
  const shown = useSyncExternalStore(watch, () => tint);
  const calm = useSyncExternalStore(watchMotion, () => Boolean(lessMotion()?.matches));
  const still = backgroundMotion === "off";
  return <div className={`backdrop${still ? " is-still" : ""}`} aria-hidden="true"><i /><i />
    {EFFECTS[shown] && !still && !calm && <ClassEffect key={shown} name={shown} />}</div>;
}

/** Colors the light and haze after a class ("class-warden") or quality ("quality-epic") while a page shows it. */
export function useTint(token) {
  useEffect(() => {
    if (!token) return;
    setTint(token);
    return () => setTint("");
  }, [token]);
}
