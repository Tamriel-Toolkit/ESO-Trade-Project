import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useRegroup } from "@/hooks/useRegroup";
import { X } from "lucide-react";
import Tabs from "@/components/Tabs";
import Gold from "@/components/Gold";
import { marks } from "@/lib/gear";
import { changeSoon, mayHaveMoved } from "@/lib/traders";
import { asBought, bySource, glyphsFor, parseGold, planShopping, shoppingText, withinGold, withoutGone } from "@/lib/shopping";
import { buildMarketplaceUrl, guildUrl } from "@/lib/marketplaceFilters";
import { requestUrl } from "@/lib/requestForm";
import { sendArt } from "@/lib/artFlight";
import { useCounting } from "@/hooks/useCounting";
import { markedSlots, saveMarkedSlots } from "@/lib/shoppingMemory";
import { ItemSlot } from "./GearSheet";
import { ShoppingTrip } from "./ShoppingTrip";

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
export function ShoppingList({ title, buildId, characterId, userId, slots, glyphs, items, wornIn, extras, server, onServer, onBought, onSkipped, onGone, onPicks, onPoint }) {
  const [mode, setMode] = useState("cheapest");
  const [bought, setBought] = useState(() => markedSlots("bought", userId, buildId, characterId));
  const [skipped, setSkipped] = useState(() => markedSlots("skipped", userId, buildId, characterId));
  const [copied, setCopied] = useState("");
  // Listings that turned out to be sold, by id. The next offer for the piece takes their place.
  const [gone, setGone] = useState(() => markedSlots("gone", userId, buildId, characterId));
  const [trip, setTrip] = useState(false);
  // The ids of the listings that were bought.
  const [paid, setPaid] = useState(() => markedSlots("paid", userId, buildId, characterId));
  const wanted = useMemo(() => asBought(withoutGone(slots.filter(slot => !skipped.has(slot.slot_id)), gone), bought, paid), [slots, skipped, gone, bought, paid]);
  const missed = slots.filter(slot => slot.listings.some(({ id }) => gone.has(id)));
  const leftOut = slots.filter(slot => skipped.has(slot.slot_id));
  const retrait = wanted.filter(slot => slot.status === "trait_mismatch");
  const wrongTrait = known => retrait.filter(slot => (slot.knows_trait ?? null) === known).map(slot => slot.slot_name).join(", ");
  const [typed, setTyped] = useState("");
  const [gold, setGold] = useState(null);
  const plan = useMemo(() => withinGold(planShopping(wanted, mode), gold, bought), [wanted, mode, gold, bought]);
  const itemAt = new Map(items.map(item => [item.slot_id, item]));
  const choices = Object.entries(MODES).map(([key, label]) => ({ key, label, ...planShopping(wanted, key) }));
  const pieces = plan.stops.flatMap(stop => stop.pieces);
  const left = pieces.filter(({ slot }) => !bought.has(slot.slot_id)).reduce((sum, { listing }) => sum + listing.price, 0);
  const counting = useCounting(left);
  const [ledger, remember] = useRegroup();
  // Waits until the typing stops, so the list doesn't empty at the first digit.
  useEffect(() => {
    const amount = parseGold(typed);
    if (amount === gold) return;
    const timer = setTimeout(() => { remember(); setGold(amount); }, 400);
    return () => clearTimeout(timer);
  }, [typed, gold, remember]);
  const closing = changeSoon(server);
  const moved = stop => mayHaveMoved(Math.max(...stop.pieces.map(({ listing }) => listing.seen_at * 1000 || 0)), server);
  const otherTraits = pieces.filter(({ listing }) => !listing.trait_matches).length;

  function toggle(mark, slotId) {
    if (mark === "skipped") remember();
    const next = new Set(mark === "bought" ? bought : skipped);
    if (!next.delete(slotId)) next.add(slotId);
    (mark === "bought" ? setBought : setSkipped)(next);
    saveMarkedSlots(mark, userId, buildId, characterId, next);
    const listing = mark === "bought" && plan.picks.get(slotId);
    if (!listing) return;
    const kept = new Set(paid);
    if (next.has(slotId)) kept.add(listing.id); else kept.delete(listing.id);
    setPaid(kept);
    saveMarkedSlots("paid", userId, buildId, characterId, kept);
  }
  function changeGone(next) {
    remember();
    setGone(next);
    saveMarkedSlots("gone", userId, buildId, characterId, next);
  }
  function buy(event, slotId) {
    if (event.target.checked) sendArt(event.target.closest("li").querySelector(".item-slot"), document.querySelector(`.gear-piece[data-slot="${slotId}"] .item-slot`));
    toggle("bought", slotId);
  }
  useEffect(() => { onBought(bought); }, [bought, onBought]);
  useEffect(() => { onSkipped(skipped); }, [skipped, onSkipped]);
  // Before anything is painted, so the prices in the gear never show a sold listing first.
  useLayoutEffect(() => { onGone(gone); }, [gone, onGone]);
  useEffect(() => { onPicks(plan.picks); }, [plan, onPicks]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shoppingText(title, plan, bought, [["Glyphs to add", glyphsFor(glyphs, skipped)], ...extras]));
      setCopied("Copied");
    } catch { setCopied("Couldn’t copy the list."); }
  }

  const stops = plan.stops.map(stop => ({ ...stop, seen: seenTogether(stop), moved: moved(stop) }));
  if (!slots.length) return <p className="shopping-done">Nothing left to buy. This character has every piece.</p>;
  return <>
    {wrongTrait(true) && <p className="shopping-note">Already worn with another trait: {wrongTrait(true)}. This character knows the right one, so a Transmute Station can change it.</p>}
    {wrongTrait(false) && <p className="shopping-note">Already worn with another trait: {wrongTrait(false)}. To change it at a Transmute Station, this character has to <Link to={`/traits?character=${characterId}`}>research the trait</Link> first.</p>}
    {wrongTrait(null) && <p className="shopping-note">Already worn with another trait: {wrongTrait(null)}. A Transmute Station can change it if the character knows the trait.</p>}
    {choices[0].stops.length > 0 ? <>
      {choices[0].stops.length !== choices[1].stops.length && <Tabs className="shopping-modes" label="Plan the trip by" value={mode} onChange={key => { remember(); setMode(key); }}
        options={choices.map(({ key, label, stops, total }) => [key, <>{label}
          <small>{stops.length} {stops.length === 1 ? "trader" : "traders"}, <Gold value={total} /></small></>])} />}
      <label className="gold-limit"><span>Gold to spend</span>
        <input className="market-input" inputMode="text" autoComplete="off" placeholder="No limit" value={typed} onChange={event => setTyped(event.target.value)} /></label>
      {plan.stops.length > 0 && <button type="button" className="market-secondary trip-open" onClick={() => setTrip(true)}>Go trader by trader</button>}
      {!plan.stops.length && <p className="shopping-note">Nothing on this list costs that little.</p>}
      <ol className="ledger" ref={ledger}>
        {stops.map(stop => ({ ...stop, done: stop.pieces.every(({ slot }) => bought.has(slot.slot_id)) })).map(stop => <li key={stop.key} className={stop.done ? "is-done" : undefined}>
          <h3 data-row={`${stop.key}:name`}>{stop.location || "Unknown location"}</h3>
          <p data-row={`${stop.key}:guild`}>{stop.guild ? <Link to={guildUrl(stop.guild, server)} title="Everything this guild sells">{stop.guild}</Link> : "Unknown guild"}{stop.done ? ", all bought" : `${stop.seen && `, ${stop.seen}`}${stop.moved ? ", may have moved since" : ""}`}</p>
          <ul>{stop.pieces.map(({ slot, listing }) => {
            const done = bought.has(slot.slot_id);
            return <li key={slot.slot_id} data-row={slot.slot_id} className={done ? "is-bought" : undefined} {...marks(slot.slot_id, onPoint)}>
              <label>
                <input type="checkbox" checked={done} onChange={event => buy(event, slot.slot_id)} aria-label={`Bought ${listing.item_name}, ${slot.slot_name}`} />
                <ItemSlot item={{ ...itemAt.get(slot.slot_id), quality: listing.quality }} worn={wornIn?.get(slot.slot_id)?.equipped_item} size="small" />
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
      <p className="shopping-note">Listings may have sold since they were last seen.{plan.stops.some(moved) && " Guilds can have another trader every Tuesday."}</p>
      {closing && <p className="shopping-note">Traders change hands {closing}. After that, some of these guilds may have moved.</p>}
      <div className="shopping-actions"><button type="button" className="market-secondary" onClick={copy}>Copy list</button><span role="status">{copied}</span></div>
    </> : wanted.length > 0 && (server === "EU" ? <div className="shopping-empty"><p>None of the missing pieces are for sale in Europe. Only PC/Mac North America has listings so far.</p>
      <button type="button" className="market-secondary" onClick={() => onServer("NA")}>Show North America</button></div>
      : <p className="shopping-empty">None of the missing pieces are for sale in North America right now.</p>)}
    {plan.later.length > 0 && <section className="shopping-rest"><h3>Later</h3>
      <p className="shopping-note">With <Gold value={plan.total + plan.later.reduce((sum, { listing }) => sum + listing.price, 0) - gold} /> more you can buy these too.</p>
      <ul>{plan.later.map(({ slot, listing }) => <li key={slot.slot_id} className="has-action"><span>{listing.item_name}</span><small>{slot.slot_name}, {listing.location || "unknown location"}</small>
        <span className="glyph-price"><Gold value={listing.price} /></span></li>)}</ul></section>}
    {missed.length > 0 && <p className="shopping-note">{missed.length === 1 ? "A listing" : "Listings"} you didn’t find {missed.length === 1 ? "is" : "are"} left out: {missed.map(slot => slot.slot_name).join(", ")}. <button type="button" className="market-link is-inline" onClick={() => changeGone(new Set())}>Put back</button></p>}
    {trip && <ShoppingTrip stops={stops} bought={bought} itemAt={itemAt} picks={new Map([...plan.picks, ...plan.later.map(({ slot, listing }) => [slot.slot_id, listing])])} onBuy={slotId => toggle("bought", slotId)} onClose={() => setTrip(false)}
      onGone={id => changeGone(new Set(gone).add(id))} onBack={id => changeGone(new Set([...gone].filter(other => other !== id)))} />}
    {leftOut.length > 0 && <section className="shopping-rest"><h3>Left out</h3>
      <ul>{leftOut.map(slot => <li key={slot.slot_id} className="has-action"><span>{slot.item_name}</span><small>{slot.slot_name}</small>
        <button type="button" className="market-link" aria-label={`Put back ${slot.item_name}, ${slot.slot_name}`} onClick={() => toggle("skipped", slot.slot_id)}>Put back</button></li>)}</ul></section>}
    {plan.notListed.length > 0 && <section className="shopping-rest"><h3>Not listed right now</h3>
      <ul>{plan.notListed.map(slot => <li key={slot.slot_id} className="has-action"><Link to={buildMarketplaceUrl({ ...itemAt.get(slot.slot_id), trait_name: "" }, server)}>{slot.item_name}</Link><small>{slot.slot_name}{slot.wanted_trait && `, ${slot.wanted_trait}`}</small>
        <Link className="market-link" aria-label={`Request ${slot.item_name}, ${slot.slot_name}`} to={requestUrl({ item_name: slot.item_name, trait_name: slot.wanted_trait, quality: itemAt.get(slot.slot_id)?.quality }, server)}>Request it</Link></li>)}</ul></section>}
    {plan.notSold.length > 0 && <section className="shopping-rest"><h3>Can’t be bought</h3>
      <ul>{bySource(plan.notSold).map(([place, pieces]) => <li key={place}><span>{place}</span><small>{pieces.map(slot => slot.item_name).join(", ")}</small></li>)}</ul></section>}
  </>;
}
