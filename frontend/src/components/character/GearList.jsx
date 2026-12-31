import { Fragment, useId, useState } from "react";
import { cleanEsoText, getEsoIconUrl, renderEsoFormattedText } from "@/lib/utils";
import { gearQuality, gearTrait } from "@/lib/gear";
import { traitEffect } from "@/lib/traits";
import "@/styles/marketplace.css";
import "@/styles/characters.css";

function details(item) {
  const trait = gearTrait(item);
  const effect = item.trait_description ? renderEsoFormattedText(item.trait_description) : traitEffect(trait);
  return [
    trait && effect && [trait, effect],
    item.enchantment_description && ["Enchantment", renderEsoFormattedText(item.enchantment_description)],
    item.enchantment && ["Enchantment", item.enchantment],
    item.armor_rating > 0 && ["Armor", item.armor_rating.toLocaleString()],
    item.weapon_power > 0 && ["Weapon damage", item.weapon_power.toLocaleString()],
    item.is_tradeable !== undefined && ["Can buy", item.is_tradeable ? "Yes" : "No"],
    item.source_location && ["Source", item.source_location],
  ].filter(Boolean);
}

function GearRow({ name, item, open, onToggle }) {
  const id = useId();
  const [iconFailed, setIconFailed] = useState(false);
  if (!item) return <tr role="row" className="is-empty"><th role="rowheader" scope="row" className="cell-slot">{name}</th>
    <td role="cell" className="cell-item" colSpan={4}>Empty</td></tr>;
  const quality = gearQuality(item);
  const facts = details(item);
  const icon = getEsoIconUrl(item.item_icon);
  const title = cleanEsoText(item.item_name);
  return <Fragment>
    <tr role="row">
      <th role="rowheader" scope="row" className="cell-slot">{name}</th>
      <td role="cell" className="cell-item"><span className="market-art" aria-hidden="true">
        {icon && !iconFailed && <img src={icon} alt="" loading="lazy" onError={() => setIconFailed(true)} />}</span>
        {facts.length ? <button type="button" className={`row-open quality-${quality.value}`} aria-expanded={open} aria-controls={id} onClick={onToggle}>{title}</button>
          : <span className={`row-name quality-${quality.value}`}>{title}</span>}</td>
      <td role="cell" className="cell-set">{cleanEsoText(item.set_name) || "–"}</td>
      <td role="cell" className="cell-trait">{gearTrait(item) || "–"}</td>
      <td role="cell" className="cell-quality">{quality.name || "–"}</td>
    </tr>
    {facts.length > 0 && <tr role="row" className="gear-details" id={id} hidden={!open}><td role="cell" colSpan={5}>
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></td></tr>}
  </Fragment>;
}

/** Gear by slot, used for characters and builds. Each slot is { slot, name, item }. */
export function GearList({ slots, label }) {
  const [open, setOpen] = useState(null);
  return <table role="table" className="market-table is-gear" aria-label={label}>
    <thead role="rowgroup"><tr role="row">{[["slot", "Slot"], ["item", "Item"], ["set", "Set"], ["trait", "Trait"], ["quality", "Quality"]].map(([key, title]) =>
      <th key={key} role="columnheader" scope="col" className={`cell-${key}`}>{title}</th>)}</tr></thead>
    <tbody role="rowgroup">{slots.map(({ slot, name, item }) => <GearRow key={slot} name={name} item={item}
      open={open === slot} onToggle={() => setOpen(open === slot ? null : slot)} />)}</tbody>
  </table>;
}
