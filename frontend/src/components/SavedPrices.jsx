import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchMarketListings, fetchSavedSearches } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import Gold from "@/components/Gold";
import { ItemSlot } from "@/components/builds/GearSheet";
import { listingParams, marketSearchParams, normalizeMarketFilters } from "@/lib/marketplaceFilters";
import { notePrice } from "@/lib/shoppingMemory";

const SHOWN = 4;
const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** The cheapest listing in each saved search, pinned ones first, and what it was the last day this person looked. */
export function SavedPrices() {
  const { user } = useAuth();
  const [searches, setSearches] = useState([]);
  useEffect(() => {
    let active = true;
    setSearches([]);
    if (!user) return;
    fetchSavedSearches().then(async result => {
      const wanted = (result?.saved_searches || []).map(({ id, name, filter_params }) => ({ id, name, filters: normalizeMarketFilters(filter_params || {}) }))
        .filter(({ filters }) => filters.server === "NA" && filters.platform === "PC").slice(0, SHOWN);
      const found = await Promise.all(wanted.map(async search => {
        const { total, listings, error } = await fetchMarketListings({ ...listingParams(search.filters), sort: "price_asc", limit: 1, offset: 0 });
        return { ...search, total, cheapest: listings[0], failed: Boolean(error) };
      }));
      if (active) setSearches(found.map(search => ({ ...search, before: search.cheapest && notePrice(user.id, search.id, search.cheapest.price) })));
    }).catch(() => {});
    return () => { active = false; };
  }, [user?.id]);
  if (!searches.length) return null;
  return <section aria-labelledby="saved-title">
    <div className="home-heading"><h2 id="saved-title">Your saved searches</h2></div>
    <ul className="home-orders home-saved">{searches.map(({ id, name, filters, total, cheapest, before, failed }) => <li key={id}>
      <ItemSlot item={cheapest} size="small" />
      <div><Link to={`/marketplace?${marketSearchParams({ ...filters, sort: "price_asc" })}`}>{name}</Link>
        <small>{failed ? "Couldn’t load prices" : total ? `${total.toLocaleString()} ${total === 1 ? "listing" : "listings"}, cheapest in ${cheapest.location || "an unknown location"}` : "Nothing for sale"}</small></div>
      {cheapest && <span className="saved-price"><b><Gold value={cheapest.price} /></b>
        {before && before.price !== cheapest.price && <small className={before.price > cheapest.price ? "is-lower" : undefined}>{before.price > cheapest.price ? "down from" : "up from"} <Gold value={before.price} /> on {date.format(new Date(before.day * 86400000 + 43200000))}</small>}</span>}
    </li>)}</ul>
  </section>;
}
