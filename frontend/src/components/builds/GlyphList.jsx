import { Link } from "react-router-dom";
import Gold from "@/components/Gold";

const placeOf = ({ location, guild_name }) => [location, guild_name].filter(Boolean).join(", ") || "Unknown location";

/** Pieces already worn that only need another enchantment, one row per glyph. */
export function GlyphList({ glyphs, nameOf, server }) {
  return <section className="shopping-rest"><h3>Enchantments to change</h3>
    <ul>{glyphs.map(({ name, slots, offer }) => <li key={name} className="has-action">
      {offer ? <Link to={`/items/${offer.game_item_id}?server=${server}`}>{name}</Link> : <span>{name}</span>}
      <small>{slots.map(nameOf).join(", ")}</small>
      {offer && <small>{placeOf(offer)}</small>}
      <span className="glyph-price">{offer ? <>from <Gold value={offer.price} /></> : "Not listed"}</span></li>)}</ul></section>;
}
