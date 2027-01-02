import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchItemMarket } from "@/api/api";
import Gold from "@/components/Gold";
import { itemUrl } from "@/lib/marketplaceFilters";

/** What an item is listed for now, so an offer isn't a guess. */
export default function MarketNow({ id, quality, server, newTab = false }) {
  const [market, setMarket] = useState(null);
  useEffect(() => {
    let active = true;
    setMarket(null);
    fetchItemMarket(id, new URLSearchParams({ server, quality })).then(result => { if (active && result?.success) setMarket(result); }).catch(() => {});
    return () => { active = false; };
  }, [id, server, quality]);
  const { chosen, listings = [] } = market || {};
  if (!chosen) return market && <p className="market-detail-note">No prices known for this one yet.</p>;
  return <p className="request-market">{listings[0] && <>Cheapest now <Gold value={listings[0].price} />. </>}
    {chosen.typical_price > 0 && <>Usually <Gold value={Math.round(chosen.typical_price)} /> each. </>}
    <Link to={itemUrl(chosen, server)} target={newTab ? "_blank" : undefined}>See prices{newTab && <span className="sr-only"> (opens in a new tab)</span>}</Link></p>;
}
