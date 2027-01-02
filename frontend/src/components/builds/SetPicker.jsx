import { useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { renderEsoFormattedText } from "@/lib/utils";
import { MarketSelect } from "@/components/MarketSelect";
import { setFits, slotsForSet } from "@/lib/buildDraft";
import { ItemSlot } from "./GearSheet";

const KINDS = { buy: "Can be bought", "Crafted / Overland": "Crafted or overland", "Dungeon / Trial": "Dungeon or trial", Monster: "Monster", Mythic: "Mythic", "Arena / Special": "Arena or special" };
const SHOWN = 60;

/** Chooses a set for one slot, or for some of `more` as well. Sets already in the build come first. */
export function SetPicker({ slot, sets, failed, onRetry, used, more = [], onPick, onClose }) {
  const searchRef = useRef(null);
  const ref = useDialogFocus(true, onClose, searchRef);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState(false);
  const [also, setAlso] = useState([]);
  const toggle = other => setAlso(current => (current.includes(other) ? current.filter(one => one !== other) : [...current, other]));
  const isKind = (set, key) => (key === "buy" ? set.is_tradeable === 1 : set.category === key);
  // Only kinds that have something for this slot.
  const kinds = useMemo(() => Object.entries(KINDS).filter(([key]) => !sets || sets.some(set => isKind(set, key) && setFits(set, slot))), [sets, slot]);
  const matches = useMemo(() => {
    const words = query.toLowerCase().replace(/['’]/g, "").split(/\s+/).filter(Boolean);
    const text = set => [set.name, set.source, ...(set.bonuses || [])].join(" ").toLowerCase().replace(/['’]/g, "");
    const fits = set => setFits(set, slot)
      && (!kind || isKind(set, kind)) && words.every(word => text(set).includes(word));
    const rank = set => (used.includes(set.name) ? 0 : 2) + (words.length && set.name.toLowerCase().replace(/['’]/g, "").startsWith(words[0]) ? 0 : 1);
    return (sets || []).filter(fits).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [sets, query, kind, used, slot]);

  return <div className="market-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="market-dialog set-picker" role="dialog" aria-modal="true" aria-labelledby="set-picker-title" ref={ref} tabIndex={-1}>
      <div className="market-dialog-heading"><h2 id="set-picker-title">Set for {slot.label.toLowerCase()}{also.length > 0 && ` and ${also.length} more`}</h2>
        <button type="button" className="market-icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
      <div className="set-picker-search">
        <label className="market-field"><span>Name, bonus or place</span><input ref={searchRef} type="search" className="market-input" value={query} maxLength={80} onChange={event => setQuery(event.target.value)} /></label>
        <MarketSelect label="Kind" empty="Any" value={kind} options={kinds} onChange={setKind} />
      </div>
      {more.length > 0 && <div className="set-picker-more">
        <button type="button" className="market-link" aria-expanded={open} onClick={() => setOpen(value => !value)}>More slots<ChevronDown size={16} aria-hidden="true" /></button>
        {open && <div role="group" aria-label="More slots">{more.map(other => <button key={other.slot_id} type="button" aria-pressed={also.includes(other)} onClick={() => toggle(other)}>{other.label}</button>)}</div>}
      </div>}
      {failed ? <div role="alert"><p>Couldn’t load the sets.</p><button type="button" className="market-secondary" onClick={onRetry}>Try again</button></div>
        : !sets ? <p role="status">Loading sets…</p> : <>
          <p role="status" className="sr-only">{matches.length} sets</p>
          {matches.length > 0 && <ul>{matches.slice(0, SHOWN).map(set => <li key={set.name}><button type="button" onClick={() => onPick(set, slotsForSet(set, slot, also))}>
            <ItemSlot item={{ item_icon: set.icon_url, quality: 5 }} size="small" />
            <span><b>{set.name}</b>{used.includes(set.name) && <em>In this build</em>}
              <small>{set.is_tradeable ? KINDS[set.category] || set.category : `Can’t be bought. ${set.source}`}</small>
              <small className="line-clamp-2">{renderEsoFormattedText(set.bonuses?.at(-1) || "")}</small></span>
          </button></li>)}</ul>}
          {!matches.length && <p>No set matches. Try fewer words.</p>}
          {matches.length > SHOWN && <p className="market-detail-note">Showing {SHOWN} of {matches.length}. Search to narrow it down.</p>}
        </>}
    </section>
  </div>;
}
