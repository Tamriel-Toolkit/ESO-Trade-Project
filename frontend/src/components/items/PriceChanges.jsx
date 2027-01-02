import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchPriceChanges } from "@/api/api";
import Gold from "@/components/Gold";
import { ItemSlot } from "@/components/builds/GearSheet";
import { itemUrl, traitAndLevel } from "@/lib/marketplaceFilters";

const SPAN = 28, WIDTH = 132, HEIGHT = 38, EDGE = 4;

/** Four weeks of prices as one line. The last of them, which is compared with the others, has a ground. */
function FourWeeks({ days }) {
  const today = Math.floor(Date.now() / 86400000);
  const prices = days.map(({ price }) => price);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const x = day => EDGE + Math.max(0, 1 - (today - day) / SPAN) * (WIDTH - 2 * EDGE);
  const y = price => HEIGHT - EDGE - ((price - low) / (high - low || 1)) * (HEIGHT - 2 * EDGE);
  const points = days.map(({ day, price }) => [x(day).toFixed(1), y(price).toFixed(1)]);
  const [endX, endY] = points.at(-1);
  return <svg className="four-weeks" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true">
    <rect x={x(today - 7)} y="0" width={WIDTH - x(today - 7)} height={HEIGHT} />
    <path d={`M${points.map(point => point.join(" ")).join("L")}`} /><circle cx={endX} cy={endY} r="2.5" /></svg>;
}

function Changes({ title, items, server }) {
  return <div className={`price-changes ${title === "Up" ? "is-up" : "is-down"}`}><h3>{title}</h3>
    {items.length ? <ul>{items.map(item => <li key={`${item.game_item_id}-${item.quality}-${item.trait_id}-${item.level}`}>
      <ItemSlot item={item} size="small" />
      <div><Link className={`quality-${item.quality}`} to={itemUrl(item, server)}>{item.item_name}</Link>
        <small>{traitAndLevel(item.trait_name, item.level)}{traitAndLevel(item.trait_name, item.level) && ", "}was <Gold value={Math.round(item.was)} /></small></div>
      <FourWeeks days={item.days} />
      <span className="price-change"><b>{item.change > 0 ? "+" : "−"}{Math.round(Math.abs(item.change) * 100)}%</b><small><Gold value={Math.round(item.price)} /></small></span>
    </li>)}</ul> : <p>Nothing moved much.</p>}</div>;
}

/** Items whose asking price moved this week. Hidden until enough listings are known to compare. */
export function PriceChanges({ server }) {
  const [changes, setChanges] = useState(null);
  useEffect(() => {
    let active = true;
    setChanges(null);
    fetchPriceChanges(server).then(result => { if (active && result?.success) setChanges(result); });
    return () => { active = false; };
  }, [server]);
  if (!changes || changes.up.length + changes.down.length < 3) return null;
  return <section aria-labelledby="changes-title">
    <div className="home-heading"><h2 id="changes-title">Price changes</h2><span>This week against the three before</span></div>
    <div className="price-changes-columns"><Changes title="Up" items={changes.up} server={server} /><Changes title="Down" items={changes.down} server={server} /></div>
  </section>;
}
