import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import Gold from "@/components/Gold";
import { marks } from "@/lib/gear";
import { bySource, planShopping, shoppingText } from "@/lib/shopping";
import { buildMarketplaceUrl } from "@/lib/marketplaceFilters";
import { requestUrl } from "@/lib/requestForm";
import { sendArt } from "@/lib/artFlight";
import { useCounting } from "@/hooks/useCounting";
import { markedSlots, saveMarkedSlots } from "@/lib/shoppingMemory";
import { ItemSlot } from "./GearSheet";
import { UpgradeList } from "./UpgradeList";

const MODES = { cheapest: "Cheapest", fewest: "Fewest stops" };

function daysAgo(seconds) {
  const days = Math.floor((Date.now() / 1000 - seconds) / 86400);
  return days < 1 ? "seen today" : days === 1 ? "seen yesterday" : `seen ${days} days ago`;
}

/** When a trader's pieces were seen, if it was the same day for all of them. */
function seenTogether({ pieces }) {
  const days = new Set(pieces.map(({ listing }) => daysAgo(listing.seen_at)));
  return days.size === 1 ? [...days][0] : "";
}

/** What to buy and where, one heading per trader. Ticks stay in this browser. */
export function ShoppingList({ title, buildId, characterId, userId, slots, glyphs, items, extras, server, onServer, onBought, onPoint }) {
  const [mode, setMode] = useState("cheapest");
  const [bought, setBought] = useState(() => markedSlots("bought", userId, buildId, characterId));
  const [skipped, setSkipped] = useState(() => markedSlots("skipped", userId, buildId, characterId));
  const [copied, setCopied] = useState("");
  const wanted = useMemo(() => slots.filter(slot => !skipped.has(slot.slot_id)), [slots, skipped]);
  const leftOut = slots.filter(slot => skipped.has(slot.slot_id));
  const retrait = wanted.filter(slot => slot.status === "trait_mismatch");
  const wrongTrait = known => retrait.filter(slot => (slot.knows_trait ?? null) === known).map(slot => slot.slot_name).join(", ");
  const plan = useMemo(() => planShopping(wanted, mode), [wanted, mode]);
  const needed = new Map(wanted.map(slot => [slot.slot_id, slot.slot_name]));
  const toAdd = glyphs.map(glyph => ({ ...glyph, slots: glyph.slots.filter(id => needed.has(id)) })).filter(glyph => glyph.slots.length);
  const itemAt = new Map(items.map(item => [item.slot_id, item]));
  const choices = Object.entries(MODES).map(([key, label]) => ({ key, label, ...planShopping(wanted, key) }));
  const pieces = plan.stops.flatMap(stop => stop.pieces);
  const left = pieces.filter(({ slot }) => !bought.has(slot.slot_id)).reduce((sum, { listing }) => sum + listing.price, 0);
  const counting = useCounting(left);
  const otherTraits = pieces.filter(({ listing }) => !listing.trait_matches).length;

  function toggle(mark, slotId) {
    const next = new Set(mark === "bought" ? bought : skipped);
    if (!next.delete(slotId)) next.add(slotId);
    (mark === "bought" ? setBought : setSkipped)(next);
    saveMarkedSlots(mark, userId, buildId, characterId, next);
  }
  function buy(event, slotId) {
    if (event.target.checked) sendArt(event.target.closest("li").querySelector(".item-slot"), document.querySelector(`.gear-piece[data-slot="${slotId}"] .item-slot`));
    toggle("bought", slotId);
  }
  useEffect(() => { onBought(bought); }, [bought, onBought]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shoppingText(title, plan, bought, [["Glyphs to add", toAdd], ...extras]));
      setCopied("Copied");
    } catch { setCopied("Couldn’t copy the list."); }
  }

  if (!slots.length) return <p className="shopping-done">Nothing left to buy. This character has every piece.</p>;
  return <>
    {wrongTrait(true) && <p className="shopping-note">Already worn with another trait: {wrongTrait(true)}. This character knows the right one, so a Transmute Station can change it.</p>}
    {wrongTrait(false) && <p className="shopping-note">Already worn with another trait: {wrongTrait(false)}. To change it at a Transmute Station, this character has to <Link to={`/traits?character=${characterId}`}>research the trait</Link> first.</p>}
    {wrongTrait(null) && <p className="shopping-note">Already worn with another trait: {wrongTrait(null)}. A Transmute Station can change it if the character knows the trait.</p>}
    {plan.stops.length > 0 ? <>
      {choices[0].stops.length !== choices[1].stops.length && <div className="shopping-modes" role="group" aria-label="Plan the trip by">
        {choices.map(({ key, label, stops, total }) => <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}>{label}
          <small>{stops.length} {stops.length === 1 ? "trader" : "traders"}, <Gold value={total} /></small></button>)}</div>}
      <ol className="ledger">
        {plan.stops.map(stop => ({ ...stop, seen: seenTogether(stop), done: stop.pieces.every(({ slot }) => bought.has(slot.slot_id)) })).map(stop => <li key={stop.key} className={stop.done ? "is-done" : undefined}>
          <h3>{stop.location || "Unknown location"}</h3>
          <p>{stop.guild || "Unknown guild"}{stop.done ? ", all bought" : stop.seen && `, ${stop.seen}`}</p>
          <ul>{stop.pieces.map(({ slot, listing }) => {
            const done = bought.has(slot.slot_id);
            return <li key={slot.slot_id} className={done ? "is-bought" : undefined} {...marks(slot.slot_id, onPoint)}>
              <label>
                <input type="checkbox" checked={done} onChange={event => buy(event, slot.slot_id)} aria-label={`Bought ${listing.item_name}, ${slot.slot_name}`} />
                <ItemSlot item={{ ...itemAt.get(slot.slot_id), quality: listing.quality }} size="small" />
                <span className="ledger-item"><span className={`ledger-name quality-${listing.quality}`}>{listing.item_name}</span>
                  <small>{slot.slot_name}, {listing.trait_matches ? listing.trait_name || "no trait" : <b>{listing.trait_name || "no trait"} instead of {slot.wanted_trait}</b>}{!stop.seen && `, ${daysAgo(listing.seen_at)}`}</small></span>
                <span className="ledger-price"><Gold value={listing.price} /></span>
              </label>
              <button type="button" className="ledger-skip" title="Leave out" aria-label={`Leave out ${listing.item_name}, ${slot.slot_name}`} onClick={() => toggle("skipped", slot.slot_id)}><X size={16} aria-hidden="true" /></button></li>;
          })}</ul>
        </li>)}
      </ol>
      <dl className="ledger-total">
        {left !== plan.total && <div><dt>Bought</dt><dd><Gold value={plan.total - left} /></dd></div>}
        <div><dt>{left !== plan.total ? "Left to pay" : "Total"}</dt><dd><Gold value={counting} /></dd></div>
      </dl>
      {otherTraits > 0 && <p className="shopping-note">{otherTraits === 1 ? "1 piece has" : `${otherTraits} pieces have`} a different trait because nobody sells the right one.</p>}
      <p className="shopping-note">Listings may have sold since they were last seen.</p>
      <div className="shopping-actions"><button type="button" className="market-secondary" onClick={copy}>Copy list</button><span role="status">{copied}</span></div>
    </> : wanted.length > 0 && (server === "EU" ? <div className="shopping-empty"><p>None of the missing pieces are for sale in Europe. Only PC/Mac North America has listings so far.</p>
      <button type="button" className="market-secondary" onClick={() => onServer("NA")}>Show North America</button></div>
      : <p className="shopping-empty">None of the missing pieces are for sale in North America right now.</p>)}
    {leftOut.length > 0 && <section className="shopping-rest"><h3>Left out</h3>
      <ul>{leftOut.map(slot => <li key={slot.slot_id} className="has-action"><span>{slot.item_name}</span><small>{slot.slot_name}</small>
        <button type="button" className="market-link" aria-label={`Put back ${slot.item_name}, ${slot.slot_name}`} onClick={() => toggle("skipped", slot.slot_id)}>Put back</button></li>)}</ul></section>}
    {plan.notListed.length > 0 && <section className="shopping-rest"><h3>Not listed right now</h3>
      <ul>{plan.notListed.map(slot => <li key={slot.slot_id} className="has-action"><Link to={buildMarketplaceUrl({ ...itemAt.get(slot.slot_id), trait_name: "" }, server)}>{slot.item_name}</Link><small>{slot.slot_name}{slot.wanted_trait && `, ${slot.wanted_trait}`}</small>
        <Link className="market-link" aria-label={`Request ${slot.item_name}, ${slot.slot_name}`} to={requestUrl({ item_name: slot.item_name, trait_name: slot.wanted_trait, quality: itemAt.get(slot.slot_id)?.quality }, server)}>Request it</Link></li>)}</ul></section>}
    {plan.notSold.length > 0 && <section className="shopping-rest"><h3>Can’t be bought</h3>
      <ul>{bySource(plan.notSold).map(([place, pieces]) => <li key={place}><span>{place}</span><small>{pieces.map(slot => slot.item_name).join(", ")}</small></li>)}</ul></section>}
    {toAdd.length > 0 && <UpgradeList title="Glyphs to add" note="A listing doesn’t say how a piece is enchanted, so check it before you buy a glyph." rows={toAdd} nameOf={id => needed.get(id)} server={server} />}
  </>;
}
