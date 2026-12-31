import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ImageOff, X } from "lucide-react";
import { cleanEsoText, renderEsoFormattedText, getEsoIconUrl } from "@/lib/utils";
import { useDialogFocus } from "@/hooks/useDialogFocus";

const QUALITY = ["", "Normal", "Fine", "Superior", "Epic", "Legendary"];
const TRAIT_NAMES = ["", "Powered", "Charged", "Precise", "Infused", "Defending", "Training", "Sharpened", "Decisive", "Intricate", "Ornate", "Sturdy", "Impenetrable", "Reinforced", "Well-Fitted", "Training", "Infused", "Invigorating", "Divines", "Ornate", "Intricate", "Healthy", "Arcane", "Robust", "Ornate", "Nirnhoned", "Nirnhoned", "Intricate", "Swift", "Harmony", "Triune", "Bloodthirsty", "Protective", "Infused", ...Array(3).fill(["Quickened", "Prolific", "Focused", "Shattering", "Aggressive", "Soothing", "Augmented", "Bolstered", "Vigorous"]).flat()];
const gold = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const formatGold = value => value == null || !Number.isFinite(Number(value)) ? "Unknown" : gold.format(value) + "g";
const absoluteTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long" });
const sqlTime = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/;

function seenAt(value) {
  if (typeof value !== "string" || !value) return null;
  const time = new Date(sqlTime.test(value) ? value.replace(" ", "T") + "Z" : value);
  return Number.isFinite(time.getTime()) && time.getTime() <= Date.now() ? time : null;
}

function seenLabel(time) {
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

function ItemArt({ item }) {
  const src = getEsoIconUrl(item.item_icon);
  const [failed, setFailed] = useState("");
  return <span className="market-art" aria-hidden="true">{src && src !== failed
    ? <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
    : <ImageOff size={20} />}</span>;
}

const COLUMNS = [
  ["item", "Item"], ["trait", "Trait", "trait_asc", "trait_desc"], ["quality", "Quality", "rarity_desc", "rarity_asc"],
  ["unit", "Price each", "price_asc", "price_desc"], ["quantity", "Quantity"], ["total", "Total", "stack_asc", "stack_desc"],
  ["guild", "Guild and location"], ["seen", "Last seen", "newest"],
];
const isDescending = sort => sort === "newest" || sort.endsWith("_desc");

function MarketRow({ item, onOpen, linkFor }) {
  const { name, trait, quality, total, unit, time } = offerFacts(item);
  // The name's click area covers the whole row. Explicit roles keep the table
  // readable by screen readers when the phone layout changes how rows display.
  return <tr role="row">
    <td role="cell" className="cell-item"><ItemArt item={item} />
      {linkFor ? <Link className={`row-open quality-${item.quality || item.item_rarity}`} to={linkFor(item, name)}>{name}</Link>
        : <button type="button" className={`row-open quality-${item.quality || item.item_rarity}`} aria-label={`Details for ${name}`} onClick={() => onOpen(item)}>{name}</button>}</td>
    <td role="cell" className="cell-trait">{trait || "–"}</td>
    <td role="cell" className="cell-quality">{quality || "–"}</td>
    <td role="cell" className="cell-unit">{formatGold(unit)}</td>
    <td role="cell" className="cell-quantity">{item.quantity?.toLocaleString() ?? "–"}{item.active_stacks > 1 && <small> × {item.active_stacks} stacks</small>}</td>
    <td role="cell" className="cell-total">{formatGold(total)}</td>
    <td role="cell" className="cell-guild">{item.guild_name || "Unknown guild"}<small>{item.location || "Unknown location"}</small></td>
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

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function TypicalPrice({ item, unit }) {
  const count = item.price_sample_count || 0;
  if (!item.typical_price) return <p className="market-detail-note">Not enough data for a typical price yet. {count === 1 ? "1 listing" : `${count} listings`} seen.</p>;
  const difference = unit > 0 ? Math.round((1 - unit / item.typical_price) * 100) : 0;
  const [first, last] = [item.price_first_seen_at, item.price_last_seen_at].map(seconds => day.format(new Date(seconds * 1000)));
  return <section aria-label="Typical price">
    <dl className="market-facts">
      <div><dt>Typical asking price</dt><dd>{formatGold(item.typical_price)} each{difference !== 0 && ` (this is ${Math.abs(difference)}% ${difference > 0 ? "lower" : "higher"})`}</dd></div>
      <div><dt>Usual range</dt><dd>{formatGold(item.typical_low_price)} – {formatGold(item.typical_high_price)}</dd></div>
    </dl>
    <p className="market-detail-note">From {count.toLocaleString()} listings seen {first === last ? `on ${first}` : `from ${first} to ${last}`}. Same quality, trait and level.</p>
  </section>;
}

export function MarketOfferDetails({ item, changed, onClose }) {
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
      <div className="market-dialog-heading"><span>Listing</span>
        <button type="button" className="market-icon-button" aria-label="Close listing" onClick={onClose}><X size={20} /></button></div>
      <div className="market-detail-item"><ItemArt item={item} /><div><h2 id="market-detail-name">{name}</h2><p>{[quality, trait, item.item_subcategory || item.item_category].filter(Boolean).join(" · ")}</p></div></div>
      {changed && <p role="status">This listing is no longer in the results.</p>}
      <dl className="market-facts">
        <div><dt>Price each</dt><dd>{formatGold(unit)}</dd></div>
        <div><dt>Total</dt><dd>{formatGold(total)} for {item.quantity ?? "unknown quantity"}</dd></div>
        {item.active_stacks > 1 && <div><dt>Identical stacks</dt><dd>{item.active_stacks}</dd></div>}
        <div><dt>Guild</dt><dd>{item.guild_name || "Unknown guild"}</dd></div>
        <div><dt>Location</dt><dd>{item.location || "Unknown location"}</dd></div>
        <div><dt>Last seen</dt><dd>{time ? absoluteTime.format(time) : "Unknown"}</dd></div>
        {item.level > 0 && <div><dt>Item level</dt><dd>{item.level}</dd></div>}
        {meta.set?.name && <div><dt>Set</dt><dd>{cleanEsoText(meta.set.name)}</dd></div>}
      </dl>
      {meta.description && <p>{renderEsoFormattedText(meta.description)}</p>}
      {trait && (item.trait_description || meta.trait_description) && <p className="market-trait-description"><strong>{trait}</strong> {renderEsoFormattedText(item.trait_description || meta.trait_description)}</p>}
      {Array.isArray(meta.set?.bonuses) && meta.set.bonuses.length > 0 && <details className="market-extra">
        <summary>Set bonuses</summary><ul>{meta.set.bonuses.slice(0, 5).map((bonus, index) => <li key={index}>{renderEsoFormattedText(bonus)}</li>)}</ul>
      </details>}
      <TypicalPrice item={item} unit={unit} />
      <p className="market-detail-note">It may have sold since it was last seen.</p>
      <button type="button" className="market-secondary" onClick={copyName}>Copy item name</button>
      <p role="status">{copyState}</p>
      {copyState.startsWith("Select") && <input aria-label="Item name to copy" className="market-input" readOnly value={name} onFocus={event => event.target.select()} />}
    </section>
  </div>;
}
