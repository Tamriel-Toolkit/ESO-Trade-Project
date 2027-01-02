import { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { renderEsoFormattedText } from "@/lib/utils";
import { MarketSelect } from "@/components/MarketSelect";
import { ItemSlot } from "./GearSheet";

const KINDS = { buy: "Can be bought", "Crafted / Overland": "Crafted or overland", "Dungeon / Trial": "Dungeon or trial", Monster: "Monster", Mythic: "Mythic", "Arena / Special": "Arena" };
const SHOWN = 60;

/** Chooses a set for one slot. Sets already in the build come first. */
export function SetPicker({ slot, sets, failed, onRetry, used, onPick, onClose }) {
  const searchRef = useRef(null);
  const ref = useDialogFocus(true, onClose, searchRef);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const matches = useMemo(() => {
    const words = query.toLowerCase().replace(/['’]/g, "").split(/\s+/).filter(Boolean);
    const text = set => [set.name, set.source, ...(set.bonuses || [])].join(" ").toLowerCase().replace(/['’]/g, "");
    const fits = set => (set.category !== "Monster" || [0, 3].includes(slot.slot_id))
      && (!kind || (kind === "buy" ? set.is_tradeable === 1 : set.category === kind)) && words.every(word => text(set).includes(word));
    const rank = set => (used.includes(set.name) ? 0 : 2) + (words.length && set.name.toLowerCase().replace(/['’]/g, "").startsWith(words[0]) ? 0 : 1);
    return (sets || []).filter(fits).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [sets, query, kind, used, slot.slot_id]);

  return <div className="market-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="market-dialog set-picker" role="dialog" aria-modal="true" aria-labelledby="set-picker-title" ref={ref} tabIndex={-1}>
      <div className="market-dialog-heading"><h2 id="set-picker-title">Set for {slot.label.toLowerCase()}</h2>
        <button type="button" className="market-icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
      <div className="set-picker-search">
        <label className="market-field"><span>Name, bonus or place</span><input ref={searchRef} type="search" className="market-input" value={query} maxLength={80} onChange={event => setQuery(event.target.value)} /></label>
        <MarketSelect label="Kind" empty="Any" value={kind} options={KINDS} onChange={setKind} />
      </div>
      {failed ? <div role="alert"><p>Couldn’t load the sets.</p><button type="button" className="market-secondary" onClick={onRetry}>Try again</button></div>
        : !sets ? <p role="status">Loading sets…</p> : <>
          <p role="status" className="sr-only">{matches.length} sets</p>
          <ul>{matches.slice(0, SHOWN).map(set => <li key={set.name}><button type="button" onClick={() => onPick(set)}>
            <ItemSlot item={{ item_icon: set.icon_url, quality: 5 }} size="small" />
            <span><b>{set.name}</b>{used.includes(set.name) && <em>In this build</em>}
              <small>{set.is_tradeable ? KINDS[set.category] || set.category : `Can’t be bought. ${set.source}`}</small>
              <small className="line-clamp-2">{renderEsoFormattedText(set.bonuses?.at(-1) || "")}</small></span>
          </button></li>)}</ul>
          {!matches.length && <p>No set matches. Try fewer words.</p>}
          {matches.length > SHOWN && <p className="market-detail-note">Showing {SHOWN} of {matches.length}. Search to narrow it down.</p>}
        </>}
    </section>
  </div>;
}
