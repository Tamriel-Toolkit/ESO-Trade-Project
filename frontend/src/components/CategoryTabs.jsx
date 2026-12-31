import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { getEsoIconUrl } from "@/lib/utils";

const ART = {
  Weapons: "gear_breton_1hsword_d.png",
  Apparel: "gear_breton_heavy_chest_d.png",
  Jewelry: "gear_breton_ring_a.png",
  Consumables: "consumable_potion_001_type_005.png",
  Materials: "crafting_tempering_alloy.png",
  Glyphs: "enchantment_weapon_frostessence.png",
  Furnishings: "housing_bre_con_barrel001.png",
  Miscellaneous: "lockpick.png",
};

function Label({ name }) {
  return <>{ART[name] && <img src={getEsoIconUrl(ART[name])} alt="" width="40" height="40" onError={event => { event.currentTarget.hidden = true; }} />}<span>{name}</span></>;
}

/** Links when given linkFor, otherwise buttons that filter the list below. */
export default function CategoryTabs({ categories, value, onChange, linkFor }) {
  const ref = useRef(null);
  // On phones the row scrolls sideways, so bring the chosen category into view.
  useEffect(() => {
    const chosen = ref.current?.querySelector("[aria-pressed=true]");
    if (chosen) ref.current.scrollLeft = chosen.offsetLeft - ref.current.offsetLeft - 60;
  }, [value]);
  if (linkFor) return <ul className="category-tabs">{categories.map(name => <li key={name}><Link to={linkFor(name)}><Label name={name} /></Link></li>)}</ul>;
  return <div ref={ref} className="category-tabs" role="group" aria-label="Category">
    {["", ...categories].map(name => <button key={name} type="button" aria-pressed={value === name} onClick={() => onChange(name)}>
      {name ? <Label name={name} /> : <span>All items</span>}</button>)}
  </div>;
}
