import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import Gold from "@/components/Gold";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { ItemSlot } from "./GearSheet";

/** Keeps a phone's screen on, where the browser can. The lock is lost when the page is hidden, so it is taken again after. */
function useScreenOn() {
  useEffect(() => {
    let lock, over = false;
    const take = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock?.request("screen").then(taken => { if (over) taken.release(); else lock = taken; }).catch(() => {});
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { over = true; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, []);
}

/** The shopping list one trader at a time, large enough to follow on a phone beside the game. */
export function ShoppingTrip({ stops: planned, bought, itemAt, picks, onBuy, onGone, onBack, onClose }) {
  const dialog = useDialogFocus(true, onClose);
  const heading = useRef(null);
  useScreenOn();
  // The traders keep the order they had when the trip began. New ones come last.
  const [order] = useState(() => planned.map(({ key }) => key));
  const rank = ({ key }) => (order.includes(key) ? order.indexOf(key) : order.length);
  const stops = [...planned].sort((a, b) => rank(a) - rank(b));
  const isDone = stop => stop.pieces.every(({ slot }) => bought.has(slot.slot_id));
  const [at, setAt] = useState(() => { const open = Math.max(0, stops.findIndex(stop => !isDone(stop))); return { key: stops[open].key, index: open }; });
  const [gone, setGone] = useState(null);
  // A trader whose last piece wasn't there is off the list, and the one after it takes its place.
  const found = stops.findIndex(stop => stop.key === at.key);
  const index = found < 0 ? Math.min(at.index, stops.length - 1) : found;
  const stop = stops[index];
  const next = gone && picks.get(gone.slot.slot_id);
  const left = stop?.pieces.filter(({ slot }) => !bought.has(slot.slot_id)).reduce((sum, { listing }) => sum + listing.price, 0);
  function go(to) {
    setGone(null);
    setAt({ key: stops[to].key, index: to });
    heading.current?.focus();
  }
  return createPortal(<section className="trip exchange-page" role="dialog" aria-modal="true" aria-label="Shopping, one trader at a time" ref={dialog} tabIndex={-1}>
    <header>
      <span>{stop ? `Trader ${index + 1} of ${stops.length}` : "No traders left"}</span>
      <button type="button" className="market-icon-button" aria-label="Close" onClick={onClose}><X size={24} /></button>
      <div className="trip-stops" aria-hidden="true">{stops.map((other, number) => <i key={other.key} className={[isDone(other) && "is-done", number === index && "is-here"].filter(Boolean).join(" ") || undefined} />)}</div>
    </header>
    <div className="trip-stop" key={stop?.key}>
      {stop ? <>
        <h2 ref={heading} tabIndex={-1}>{stop.location || "Unknown location"}</h2>
        <p>{stop.guild || "Unknown guild"}{stop.seen && `, ${stop.seen}`}{stop.moved && ", may have moved since"}</p>
        <ul>{stop.pieces.map(({ slot, listing }) => {
          const done = bought.has(slot.slot_id);
          return <li key={slot.slot_id} className={done ? "is-bought" : undefined}>
            <label><ItemSlot item={{ ...itemAt.get(slot.slot_id), quality: listing.quality }} />
              <span><b className={`quality-${listing.quality}`}>{listing.item_name}</b>
                <small>{slot.slot_name}, {listing.trait_name || "no trait"}</small>
                <Gold value={listing.price} /></span>
              <input type="checkbox" checked={done} onChange={() => onBuy(slot.slot_id)} aria-label={`Bought ${listing.item_name}, ${slot.slot_name}`} /><span className="trip-tick" aria-hidden="true"><Check size={22} /></span></label>
            {!done && <button type="button" className="market-link" aria-label={`${listing.item_name}, ${slot.slot_name}, is not there`} onClick={() => { setAt({ key: stop.key, index }); setGone({ slot, listing }); onGone(listing.id); }}>Not there</button>}
          </li>;
        })}</ul></> : <h2 ref={heading} tabIndex={-1}>Nobody else sells these pieces</h2>}
      <div role="status">{gone && <p className="trip-gone"><span>{gone.listing.item_name}: {next ? <>next one in {next.location || "an unknown location"} for <Gold value={next.price} /></> : "nobody else sells it"}.</span>
        <button type="button" className="market-link" onClick={() => { onBack(gone.listing.id); setGone(null); }}>Put back</button></p>}</div>
    </div>
    <footer>
      {stop && <p>{left ? <>Left to pay here <b><Gold value={left} /></b></> : "All bought here"}</p>}
      <div><button type="button" className="market-secondary" disabled={index < 1} onClick={() => go(index - 1)}>Previous</button>
        {index < stops.length - 1 ? <button type="button" className={left ? "market-secondary" : "exchange-primary"} onClick={() => go(index + 1)}>Next trader</button>
          : <button type="button" className={left ? "market-secondary" : "exchange-primary"} onClick={onClose}>Finish</button>}</div>
    </footer>
  </section>, document.body);
}
