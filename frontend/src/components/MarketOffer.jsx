import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ImageOff, X } from "lucide-react";
import { cleanEsoText, renderEsoFormattedText, getEsoIconUrl } from "@/lib/utils";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { TRAIT_NAMES, traitEffect } from "@/lib/traits";
import { tipFor } from "@/lib/itemTip";
import { useArtFlight } from "@/lib/artFlight";
import { PriceScale } from "@/components/items/PriceScale";
import Gold from "@/components/Gold";
import { marks } from "@/lib/gear";
import { mayHaveMoved } from "@/lib/traders";
import { guildUrl, itemUrl, setUrl, traitAndLevel } from "@/lib/marketplaceFilters";

export const QUALITY = ["", "Normal", "Fine", "Superior", "Epic", "Legendary"];
const absoluteTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const sqlTime = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/;

function seenAt(value) {
  if (typeof value !== "string" || !value) return null;
  const time = new Date(sqlTime.test(value) ? value.replace(" ", "T") + "Z" : value);
  return Number.isFinite(time.getTime()) && time.getTime() <= Date.now() ? time : null;
}

export function seenLabel(time) {
  if (!time) return "Unknown";
  const minutes = Math.floor((Date.now() - time.getTime()) / 60000);
  if (minutes < 1) return "Just now";
  const hours = Math.floor(minutes / 60);
  if (hours < 1) return `${minutes} min ago`;
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function offerFacts(item) {
  const quantity = item.quantity;
  const total = item.total_price ?? (quantity > 0 && item.price != null ? Math.round(item.price * quantity) : null);
  const trait = item.trait_name || TRAIT_NAMES[item.trait_id || item.item_metadata?.trait_id];
  return { name: cleanEsoText(item.item_name), quality: QUALITY[item.quality || item.item_rarity],
    trait, time: seenAt(item.discovered_at), total, unit: total != null && quantity > 0 ? total / quantity : null };
}

function ItemArt({ item, opened }) {
  const picture = useArtFlight(opened, true);
  const src = getEsoIconUrl(item.item_icon);
  const [failed, setFailed] = useState("");
  return <span className="market-art" ref={tipFor(item)} aria-hidden="true">{src && src !== failed
    ? <img ref={picture} src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
    : <ImageOff size={20} />}</span>;
}

const COLUMNS = [
  ["item", "Item"], ["trait", "Trait", "trait_asc", "trait_desc"], ["quality", "Quality", "rarity_desc", "rarity_asc"],
  ["unit", "Price each", "price_asc", "price_desc"], ["quantity", "Quantity"], ["total", "Total", "stack_asc", "stack_desc"],
  ["guild", "Location and guild"], ["seen", "Last seen", "newest"],
];
const isDescending = sort => sort === "newest" || sort.endsWith("_desc");

function MarketRow({ item, onOpen, linkFor, onPoint, needed }) {
  const { name, trait, quality, total, unit, time } = offerFacts(item);
  // The name's click area covers the whole row. Explicit roles keep the table
  // readable by screen readers when the phone layout changes how rows display.
  const point = onPoint && marks(item.price, onPoint);
  const detail = traitAndLevel(trait, item.level);
  return <tr role="row" {...point} className={[item.quantity === 1 && "is-one", detail && "has-trait"].filter(Boolean).join(" ") || undefined}>
    <td role="cell" className="cell-item"><ItemArt item={item} />
      {linkFor ? <Link className={`row-open quality-${item.quality || item.item_rarity}`} to={linkFor(item, name)}>{name}</Link>
        : <button type="button" className={`row-open quality-${item.quality || item.item_rarity}`} aria-label={`Details for ${name}`} onClick={() => onOpen(item)}>{name}</button>}
      {needed?.ids.has(item.listing_id) && <Link className="row-needed" title={needed.build} to={needed.url}>{needed.name} needs this</Link>}</td>
    <td role="cell" className="cell-trait">{detail || "–"}</td>
    <td role="cell" className="cell-quality">{quality || "–"}</td>
    <td role="cell" className="cell-unit"><Gold value={unit} /></td>
    <td role="cell" className="cell-quantity">{item.quantity?.toLocaleString() ?? "–"}{item.active_stacks > 1 && <small> × {item.active_stacks} stacks</small>}</td>
    <td role="cell" className="cell-total" data-quantity={item.quantity}><Gold value={total} /></td>
    <td role="cell" className="cell-guild">{item.location || "Unknown location"}<small>{item.guild_name || "Unknown guild"}</small></td>
    <td role="cell" className="cell-seen">{seenLabel(time)}</td>
  </tr>;
}

export function MarketTable({ items, sort, onSort, compact, label, ...rowProps }) {
  return <table role="table" className={"market-table" + (compact ? " is-compact" : "")} aria-label={label}>
    <thead role="rowgroup"><tr role="row">{COLUMNS.map(([key, title, first, second]) => {
      const active = onSort && (sort === first || sort === second) && Boolean(first);
      return <th key={key} role="columnheader" scope="col" className={"cell-" + key}
        aria-sort={active ? (isDescending(sort) ? "descending" : "ascending") : undefined}>
        {onSort && first ? <button type="button" onClick={() => onSort(active && sort === first && second ? second : first)}>{title}
          {active && (isDescending(sort) ? <ArrowDown size={13} aria-hidden="true" /> : <ArrowUp size={13} aria-hidden="true" />)}</button> : title}</th>;
    })}</tr></thead>
    <tbody role="rowgroup">{items.map(item => <MarketRow key={item.listing_id} item={item} {...rowProps} />)}</tbody>
  </table>;
}

/** Half a gold says nothing about a typical price, except for very cheap items. */
const typical = value => (value >= 100 ? Math.round(value) : value);
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function TypicalPrice({ item, unit, prices = unit > 0 ? [unit] : [], pointed }) {
  const count = item.price_sample_count || 0;
  if (!item.typical_price) return <p className="market-detail-note">Not enough data for a typical price yet. {count === 1 ? "1 listing" : `${count} listings`} seen.</p>;
  const difference = unit > 0 ? Math.round((1 - unit / item.typical_price) * 100) : 0;
  const [first, last] = [item.price_first_seen_at, item.price_last_seen_at].map(seconds => day.format(new Date(seconds * 1000)));
  return <section aria-label="Typical price">
    <dl className="market-facts">
      <div><dt>Typical asking price</dt><dd><Gold value={typical(item.typical_price)} /> each{difference !== 0 && ` (this is ${Math.abs(difference)}% ${difference > 0 ? "lower" : "higher"})`}</dd></div>
      <div><dt>Usual range</dt><dd><Gold value={typical(item.typical_low_price)} /> – <Gold value={typical(item.typical_high_price)} /></dd></div>
    </dl>
    <PriceScale low={item.typical_low_price} typical={item.typical_price} high={item.typical_high_price} prices={prices} pointed={pointed} label={unit > 0 ? "This listing" : "For sale now"} />
    <p className="market-detail-note">From {count.toLocaleString()} listings seen {first === last ? `on ${first}` : `from ${first} to ${last}`}. Same quality, trait and level.</p>
  </section>;
}

/** What an item does: its description, trait and set bonuses. */
export function ItemText({ item }) {
  const { trait } = offerFacts(item);
  const meta = item.item_metadata || {};
  const traitText = item.trait_description || ((!item.trait_id || Number(meta.trait_id) === item.trait_id) && meta.trait_description) || traitEffect(trait, item.trait_id || Number(meta.trait_id));
  const bonuses = Array.isArray(meta.set?.bonuses) ? meta.set.bonuses.slice(0, 5) : [];
  return <div className="tooltip-text">
    {meta.description && <p>{renderEsoFormattedText(meta.description)}</p>}
    {trait && <><p className="tooltip-heading">{trait}</p>{traitText && <p>{renderEsoFormattedText(traitText)}</p>}</>}
    {meta.set?.name && <p className="tooltip-heading">Set: <Link to={setUrl(cleanEsoText(meta.set.name))}>{cleanEsoText(meta.set.name)}</Link></p>}
    {bonuses.length > 0 && <ul>{bonuses.map((bonus, index) => <li key={index}>{renderEsoFormattedText(bonus)}</li>)}</ul>}
  </div>;
}

export function MarketOfferDetails({ item, changed, onItemPage, onClose }) {
  const ref = useDialogFocus(true, onClose);
  const [copyState, setCopyState] = useState("");
  const { name, trait, quality, total, unit, time } = offerFacts(item);
  const meta = item.item_metadata || {};
  async function copyName() {
    try {
      await navigator.clipboard.writeText(name);
      setCopyState("Copied");
    } catch {
      setCopyState("Select the name below to copy it.");
    }
  }
  return <div className="market-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="market-dialog" role="dialog" aria-modal="true" aria-labelledby="market-detail-name" ref={ref} tabIndex={-1}>
      <div className="market-dialog-heading"><span>{item.item_subcategory || item.item_category || "Listing"}</span>
        <button type="button" className="market-icon-button" aria-label="Close listing" onClick={onClose}><X size={20} /></button></div>
      <div className="market-detail-item"><ItemArt item={item} opened /><div><h2 id="market-detail-name" className={`quality-${item.quality || item.item_rarity}`}>{name}</h2>
        <p>{[quality, item.level > 0 && `Item level ${item.level}`].filter(Boolean).join(", ")}</p></div></div>
      {(meta.description || trait || meta.set?.name) && <div className="tooltip-rule" />}
      <ItemText item={item} />
      {changed && <p role="status">This listing is no longer in the results.</p>}
      <dl className="market-facts">
        <div><dt>{item.quantity === 1 ? "Price" : "Price each"}</dt><dd><Gold value={unit} /></dd></div>
        {item.quantity !== 1 && <div><dt>Total</dt><dd><Gold value={total} /> for {item.quantity?.toLocaleString() ?? "unknown quantity"}</dd></div>}
        {item.active_stacks > 1 && <div><dt>Identical stacks</dt><dd>{item.active_stacks}</dd></div>}
        <div><dt>Location</dt><dd>{item.location || "Unknown location"}{mayHaveMoved(time, item.server) && <small>Traders have changed hands since, so the guild may have moved.</small>}</dd></div>
        <div><dt>Guild</dt><dd>{item.guild_name ? <Link to={guildUrl(item.guild_name, item.server)} aria-label={`Everything ${item.guild_name} sells`}>{item.guild_name}</Link> : "Unknown guild"}</dd></div>
        <div><dt>Last seen</dt><dd>{seenLabel(time)}{time && <small>{absoluteTime.format(time)}</small>}</dd></div>
      </dl>
      <TypicalPrice item={item} unit={unit} />
      <p className="market-detail-note">It may have sold since it was last seen.</p>
      <div className="market-actions">{!onItemPage && item.game_item_id && <Link className="market-secondary" to={itemUrl(item, item.server)}>Price history</Link>}
        <button type="button" className="market-secondary" onClick={copyName}>Copy item name</button></div>
      <p role="status">{copyState}</p>
      {copyState.startsWith("Select") && <input aria-label="Item name to copy" className="market-input" readOnly value={name} onFocus={event => event.target.select()} />}
    </section>
  </div>;
}
