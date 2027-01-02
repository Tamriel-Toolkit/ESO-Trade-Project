import { useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import Gold from "@/components/Gold";
import { cleanEsoText, getEsoIconUrl, renderEsoFormattedText } from "@/lib/utils";
import { tipFor } from "@/lib/itemTip";
import { useArtFlight } from "@/lib/artFlight";
import { gearFacts, gearQuality, gearTrait } from "@/lib/gear";
import { buildMarketplaceUrl } from "@/lib/marketplaceFilters";

// The order of the game's character window: armor on one side, jewelry and weapons on the other.
// Builds number their slots, characters name them.
const GROUPS = [
  ["Armor", [0, 3, 2, 16, 6, 7, 8, "head", "shoulders", "chest", "hands", "waist", "legs", "feet"]],
  ["Jewelry", [1, 9, 10, 11, "neck", "ring1", "ring2"]],
  ["Weapons", [4, 5, 12, 20, 13, 21, "main", "off", "back-main", "back-off"]],
];
const STATUS = { trait_mismatch: "Wrong trait", missing: "Needed" };

export function ItemSlot({ item, worn, size }) {
  const [failed, setFailed] = useState(false);
  const picture = useArtFlight(size === "large");
  const icon = getEsoIconUrl(item?.item_icon);
  return <span className={`item-slot quality-edge-${item ? gearQuality(item).value : 0}${size ? ` is-${size}` : ""}`} ref={tipFor(size === "large" ? null : item, worn)} aria-hidden="true">
    {icon && !failed && <img ref={picture} src={icon} alt="" loading="lazy" onError={() => setFailed(true)} />}</span>;
}

function SheetRow({ slot, name, item, comparison, offer, bought, link, aside, picked }) {
  if (!item) return <li className={`gear-piece is-empty${aside ? " is-aside" : ""}`}><ItemSlot /><span className="gear-piece-text"><small>{name}</small><span>Empty</span></span></li>;
  const { status, equipped_item: worn, other_bar: otherBar, glyph, lowerQuality } = comparison || {};
  const quality = gearQuality(item);
  const facts = [["Quality", quality.name], ...gearFacts(item),
    offer && item.is_tradeable === 0 && ["Comes from", item.source_location],
    worn && status !== "matched" && ["Wearing now", [cleanEsoText(worn.item_name), gearTrait(worn), worn.outgrown && `level ${worn.outgrown}`].filter(Boolean).join(", ")],
    lowerQuality && ["Quality now", gearQuality(worn).name],
    glyph && ["Enchantment now", worn.enchantment_description ? renderEsoFormattedText(worn.enchantment_description) : "None"]].filter(fact => fact?.[1]);
  return <li data-slot={slot} className={`gear-piece${bought ? " is-matched" : status ? ` is-${status}` : ""}${aside ? " is-aside" : ""}${picked ? " is-picked" : ""}`}>
    <details>
      <summary>
        <ItemSlot item={item} worn={status !== "matched" || lowerQuality ? worn : null} />
        <span className="gear-piece-text">
          <small>{name}</small>
          <span className={`gear-piece-name quality-${quality.value}`}>{cleanEsoText(item.item_name)}</span>
          <small>{[cleanEsoText(item.set_name), gearTrait(item)].filter(Boolean).join(", ")}</small>
        </span>
        {(status || offer) && <span className="gear-piece-status">
          {bought ? <span><Check size={15} aria-hidden="true" />Bought</span> : status === "matched" ? <><span><Check size={15} aria-hidden="true" />{otherBar ? "Worn, other bar" : "Worn"}</span>{glyph && <span className="is-other">Other enchantment</span>}{lowerQuality && <span className="is-other">Lower quality</span>}</> : <>
            {(status === "trait_mismatch" || !offer) && <span>{STATUS[status]}</span>}
            {offer?.otherTrait && <span>Other trait</span>}
            {offer && <b>{offer.price != null ? <>from <Gold value={offer.price} /></> : offer.text}</b>}</>}
        </span>}
      </summary>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {link && <Link className="market-link" to={link}>See all listings</Link>}
    </details>
  </li>;
}

/** Gear laid out like the character window. Each slot is { slot, name, item }; `comparisons` says what is worn in it, `offers` what it costs, `bought` which slots are ticked off.
    While a set is `marked`, the pieces of other sets step back. `picked` is the slot someone points at in the shopping list. */
export function GearSheet({ slots, comparisons, offers, bought, server, marked, picked }) {
  const placed = new Set(GROUPS.flatMap(([, keys]) => keys));
  const groups = [...GROUPS.map(([title, keys]) => [title, keys.flatMap(key => slots.filter(({ slot }) => slot === key))]),
    ["Other", slots.filter(({ slot }) => !placed.has(slot))]];
  return <div className="gear-sheet">
    {groups.filter(([, list]) => list.length).map(([title, list]) => <section key={title} className={`gear-group is-${title.toLowerCase()}`}>
      <h3>{title}</h3>
      <ul>{list.map(({ slot, name, item }, index) => <SheetRow key={`${slot}-${index}`} slot={slot} bought={bought?.has(slot)} picked={picked === slot} aside={Boolean(marked) && cleanEsoText(item?.set_name) !== marked} name={name} item={item} comparison={comparisons?.get(slot)} offer={offers?.get(slot)}
        link={item && server && item.is_tradeable ? buildMarketplaceUrl(item, server) : null} />)}</ul>
    </section>)}
  </div>;
}
