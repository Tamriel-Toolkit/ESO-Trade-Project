import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { fetchSets } from "@/api/api";
import { gearQuality, gearTrait } from "@/lib/gear";
import { artAt } from "@/lib/itemTip";
import { watchPressedArt } from "@/lib/artFlight";
import { traitEffect } from "@/lib/traits";
import { cleanEsoText, renderEsoFormattedText } from "@/lib/utils";
import "@/styles/item-tooltip.css";

const GAP = 10;
const bonusesOf = new Map();

/** Each set is asked for once. A failed request may be tried again. */
function loadBonuses(name) {
  const base = name.replace(/^Perfected /, "");
  if (!bonusesOf.has(name)) bonusesOf.set(name, fetchSets({ search: base, limit: 50 }).then(result => {
    if (!result?.success) throw new Error("Couldn’t load the set.");
    const called = wanted => result.sets.find(set => set.name.toLowerCase() === wanted.toLowerCase());
    return (called(name) || called(base))?.bonuses || [];
  }).catch(() => { bonusesOf.delete(name); return []; }));
  return bonusesOf.get(name);
}

function Tooltip({ art, item }) {
  const ref = useRef(null);
  const meta = item.item_metadata || {};
  const setName = cleanEsoText(item.set_name || meta.set?.name);
  const known = meta.set?.bonuses;
  const [loaded, setLoaded] = useState([]);
  useEffect(() => {
    let current = true;
    setLoaded([]);
    if (setName && !known) loadBonuses(setName).then(bonuses => { if (current) setLoaded(bonuses); });
    return () => { current = false; };
  }, [setName, known]);
  const bonuses = known || loaded;

  // Beside the art, on whichever side has room, and always fully on screen.
  useLayoutEffect(() => {
    const tip = ref.current, at = art.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = tip;
    const left = at.right + GAP + width <= window.innerWidth ? at.right + GAP : Math.max(GAP, at.left - GAP - width);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(GAP, Math.min(at.top, window.innerHeight - height - GAP))}px`;
  }, [art, item, bonuses]);

  useEffect(() => {
    art.dataset.pointed = "";
    return () => { delete art.dataset.pointed; };
  }, [art]);

  const quality = gearQuality({ ...item, quality: item.quality || item.item_rarity });
  const trait = gearTrait(item);
  const effect = item.trait_description || traitEffect(trait, item.trait_id);
  // The same details are on the item's own page, so screen readers skip this copy.
  return <div ref={ref} className="item-tooltip tooltip-text" aria-hidden="true">
    <b className={`quality-${quality.value}`}>{cleanEsoText(item.item_name)}</b>
    {quality.name && <p>{quality.name}</p>}
    {(trait || setName) && <div className="tooltip-rule" />}
    {trait && <><h3>{trait}</h3>{effect && <p>{renderEsoFormattedText(effect)}</p>}</>}
    {setName && <h3>Set: {setName}</h3>}
    {bonuses.length > 0 && <ul>{bonuses.slice(0, 6).map((bonus, index) => <li key={index}>{renderEsoFormattedText(bonus)}</li>)}</ul>}
  </div>;
}

/** One tooltip for the whole site. It follows the mouse and never appears on touch. */
export default function ItemTooltip() {
  const { key } = useLocation();
  const [shown, setShown] = useState(null);
  useEffect(() => { setShown(null); }, [key]);
  useEffect(watchPressedArt, []);
  useEffect(() => {
    let frame = 0;
    const hide = () => { cancelAnimationFrame(frame); setShown(null); };
    const move = event => {
      if (event.pointerType !== "mouse") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const found = artAt(event.clientX, event.clientY);
        setShown(last => (last?.element === found?.element && last?.item === found?.item ? last : found));
      });
    };
    const escape = event => { if (event.key === "Escape") hide(); };
    const events = [["pointermove", move], ["pointerdown", hide], ["scroll", hide], ["keydown", escape]];
    for (const [name, listener] of events) document.addEventListener(name, listener, { capture: true, passive: true });
    document.documentElement.addEventListener("pointerleave", hide);
    return () => {
      cancelAnimationFrame(frame);
      for (const [name, listener] of events) document.removeEventListener(name, listener, { capture: true });
      document.documentElement.removeEventListener("pointerleave", hide);
    };
  }, []);
  return shown && <Tooltip art={shown.element} item={shown.item} />;
}
