import { useEffect } from "react";
import { useSettings } from "@/context/SettingsContext";
import "@/styles/backdrop.css";

/** The light and slow haze behind every page. */
export default function Backdrop() {
  const { backgroundMotion } = useSettings();
  return <div className={`backdrop${backgroundMotion === "off" ? " is-still" : ""}`} aria-hidden="true"><i /><i /></div>;
}

/** Colors the light and haze after a class ("class-warden") or quality ("quality-epic") while a page shows it. */
export function useTint(token) {
  useEffect(() => {
    if (!token) return;
    const { style } = document.documentElement;
    style.setProperty("--tint", `var(--${token})`);
    return () => { style.removeProperty("--tint"); };
  }, [token]);
}
