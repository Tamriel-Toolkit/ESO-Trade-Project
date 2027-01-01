import { useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { cleanEsoText, getEsoIconUrl } from "@/lib/utils";
import { gearQuality, gearTrait } from "@/lib/gear";
import { buildMarketplaceUrl } from "@/lib/marketplaceFilters";

// The order of the game's character window: armor on one side, jewelry and weapons on the other.
const GROUPS = [
  ["Armor", [0, 3, 2, 16, 6, 7, 8]],
  ["Jewelry", [1, 9, 10, 11]],
  ["Weapons", [4, 5, 12, 20, 13, 21]],
];
const STATUS = { matched: "Worn", trait_mismatch: "Wrong trait", missing: "Needed" };

export function ItemSlot({ item, size }) {
  const [failed, setFailed] = useState(false);
  const icon = getEsoIconUrl(item?.item_icon);
  return <span className={`item-slot quality-edge-${item ? gearQuality(item).value : 0}${size ? ` is-${size}` : ""}`} aria-hidden="true">
    {icon && !failed && <img src={icon} alt="" loading="lazy" onError={() => setFailed(true)} />}</span>;
}

function SheetRow({ item, comparison, server }) {
  const { status, equipped_item: worn } = comparison || {};
  const name = cleanEsoText(item.item_name);
  const facts = [
    ["Quality", gearQuality(item).name], ["Enchantment", item.enchantment],
    ["Source", item.source_location], worn && status !== "matched" && ["Wearing now", [cleanEsoText(worn.item_name), gearTrait(worn)].filter(Boolean).join(", ")],
  ].filter(fact => fact?.[1]);
  return <li className={status ? `gear-piece is-${status}` : "gear-piece"}>
    <details>
      <summary>
        <ItemSlot item={item} />
        <span className="gear-piece-text">
          <small>{item.slot_name}</small>
          <span className={`gear-piece-name quality-${gearQuality(item).value}`}>{name}</span>
          <small>{[cleanEsoText(item.set_name), gearTrait(item)].filter(Boolean).join(", ")}</small>
        </span>
        {status && <span className="gear-piece-status">{status === "matched" && <Check size={15} aria-hidden="true" />}{STATUS[status]}</span>}
      </summary>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {Boolean(item.is_tradeable) && <Link className="market-link" to={buildMarketplaceUrl(item, server)}>See all listings</Link>}
    </details>
  </li>;
}

/** A build's gear laid out like the character window. `comparisons` maps slot numbers to what the character wears. */
export function GearSheet({ items, comparisons, server }) {
  const placed = new Set(GROUPS.flatMap(([, slots]) => slots));
  const groups = GROUPS.map(([title, slots]) => [title, slots.flatMap(slot => items.filter(item => item.slot_id === slot))]);
  const other = items.filter(item => !placed.has(item.slot_id));
  if (other.length) groups.push(["Other", other]);
  return <div className="gear-sheet">
    {groups.filter(([, list]) => list.length).map(([title, list]) => <section key={title} className={`gear-group is-${title.toLowerCase()}`}>
      <h3>{title}</h3>
      <ul>{list.map(item => <SheetRow key={item.id ?? item.slot_id} item={item} comparison={comparisons?.get(item.slot_id)} server={server} />)}</ul>
    </section>)}
  </div>;
}
