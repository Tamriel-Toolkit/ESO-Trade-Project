import { Link } from "react-router-dom";
import Gold from "@/components/Gold";

const placeOf = ({ location, guild_name }) => [location, guild_name].filter(Boolean).join(", ") || "Unknown location";

/** What goes on the pieces, such as glyphs, one row per item with the slots it is for. */
export function UpgradeList({ title, rows, nameOf, server, each, note }) {
  return <section className="shopping-rest"><h3>{title}</h3>
    {note && <p className="shopping-note">{note}</p>}
    <ul>{rows.map(({ name, slots, offer }) => <li key={name} className="has-action">
      {offer ? <Link to={`/items/${offer.game_item_id}?server=${server}`}>{name}</Link> : <span>{name}</span>}
      <small>{slots.map(nameOf).join(", ")}</small>
      {offer && <small>{placeOf(offer)}</small>}
      <span className="glyph-price">{offer ? <>from <Gold value={offer.price} />{(each || slots.length > 1) && " each"}</> : "Not listed"}</span></li>)}</ul></section>;
}
