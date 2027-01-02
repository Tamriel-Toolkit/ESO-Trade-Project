import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { fetchItemMarket } from "@/api/api";
import { useTheme } from "@/components/theme-provider";
import Navbar from "@/components/ui/navbar";
import PagePlaceholder from "@/components/PagePlaceholder";
import { useTitle } from "@/hooks/useTitle";
import Missing from "@/components/Missing";
import { useTint } from "@/components/Backdrop";
import RecoveryBoundary from "@/components/RecoveryBoundary";
import { ItemSlot } from "@/components/builds/GearSheet";
import { ItemText, MarketOfferDetails, MarketTable, QUALITY, TypicalPrice } from "@/components/MarketOffer";
import { MarketSelect } from "@/components/MarketSelect";
import { PriceGraph } from "@/components/items/PriceGraph";
import { requestUrl } from "@/lib/requestForm";
import { itemUrl } from "@/lib/marketplaceFilters";
import { linesFromParam, linesToParam } from "@/lib/priceGraph";
import { slotLabel } from "@/lib/buildDraft";
import "@/styles/marketplace.css";
import "@/styles/build-page.css";
import "@/styles/item-page.css";

const SERVERS = { NA: "North America", EU: "Europe" };
const traitLabel = variant => variant.trait_name || "No trait";

/** Trait, quality and level, each listing only what has been seen for sale. */
function VariantPicker({ variants, chosen, onChoose }) {
  const fields = [
    ["Trait", "trait_id", traitLabel], ["Quality", "quality", variant => QUALITY[variant.quality]], ["Item level", "level", variant => String(variant.level)],
  ];
  return fields.map(([label, key, name]) => {
    const options = [...new Map([...variants].sort((a, b) => (key === "trait_id" ? traitLabel(a).localeCompare(traitLabel(b)) : a[key] - b[key])).map(variant => [String(variant[key]), name(variant)]))];
    if (options.length < 2) return null;
    // Keep the other choices when that combination exists. Variants come most seen first.
    const closeness = variant => fields.filter(([, other]) => other !== key && variant[other] === chosen[other]).length;
    return <MarketSelect key={key} label={label} value={String(chosen[key])} options={options} onChange={value => onChoose(variants.filter(variant => String(variant[key]) === value)
      .reduce((best, variant) => (closeness(variant) > closeness(best) ? variant : best)))} />;
  });
}

export default function ItemPage() {
  const { itemId } = useParams();
  const { serverLocation } = useTheme();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(null);
  const [pointed, setPointed] = useState(null);
  const server = SERVERS[params.get("server")] ? params.get("server") : SERVERS[serverLocation] ? serverLocation : "NA";
  const query = new URLSearchParams({ server });
  for (const key of ["quality", "trait", "level"]) if (params.get(key)) query.set(key, params.get(key));
  const request = `${itemId}?${query}`;
  const lines = linesFromParam(params.get("lines"));

  useEffect(() => {
    let active = true;
    const [id, search] = request.split("?");
    fetchItemMarket(id, search).then(result => { if (active) setState(previous => (result?.success ? { request, ...result } : { ...previous, request, error: result?.error || "Check your connection and try again." })); });
    return () => { active = false; };
  }, [request, attempt]);

  // The previous prices stay, faded, while another choice loads.
  const loading = state.request !== request;
  const { item, variants, chosen, history, ignored, listings, total, builds, error } = state;
  const choose = variant => navigate(itemUrl(variant, server, params.get("lines")), { replace: true });
  const change = (key, value) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  const shown = item && { ...item, quality: chosen?.quality || item.item_rarity, level: chosen?.level, trait_name: chosen?.trait_name, trait_id: chosen?.trait_id ?? item.trait_id };
  // Normal quality is white, which would only make the page grey.
  useTint(shown?.quality > 1 && QUALITY[shown.quality] && `quality-${QUALITY[shown.quality].toLowerCase()}`);
  useTitle(!error && item?.item_name);
  // The stored text describes the trait of this item ID only.
  if (shown && shown.trait_id !== item.trait_id) shown.item_metadata = { ...item.item_metadata, trait_description: null };
  const search = item && `/marketplace?${new URLSearchParams({ server, platform: "PC", search: item.item_name })}`;

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container item-page">
      <Link to="/marketplace" className="market-link">All prices</Link>
      {error === "Item not found." && !loading ? <Missing title="No such item" text="The link may be wrong. Search for the item by name." />
        : error && !loading ? <div role="alert" className="market-message"><h1>Couldn’t open this item</h1><p>{error}</p>
        <button type="button" className="market-secondary" onClick={() => { setState({}); setAttempt(value => value + 1); }}>Try again</button></div>
        : !item ? <PagePlaceholder shape="item">Loading item…</PagePlaceholder> : <div className="item-columns" aria-busy={loading}>
          <section className="item-card" aria-labelledby="item-name">
            <ItemSlot item={shown} size="large" />
            <p>{[item.item_subcategory || item.item_category, shown.level > 0 && `Item level ${shown.level}`].filter(Boolean).join(", ")}</p>
            <h1 id="item-name" className={`quality-${shown.quality}`}>{item.item_name}</h1>
            <p>{QUALITY[shown.quality]}</p>
            <div className="tooltip-rule" />
            <ItemText item={shown} />
          </section>
          <div className="item-prices">
            <section aria-labelledby="price-title">
              <h2 id="price-title">Price</h2>
              <div className="item-choices">
                {chosen && <VariantPicker variants={variants} chosen={chosen} onChoose={choose} />}
                <MarketSelect label="Server" value={server} options={SERVERS} onChange={value => change("server", value)} />
              </div>
              {chosen ? <TypicalPrice key={state.request} item={chosen} prices={listings.map(listing => listing.price)} pointed={pointed} /> : <p className="market-detail-note item-unseen">{variants.length ? "This combination hasn’t been seen for sale." : `Nobody has shared a listing for this item in ${SERVERS[server]} yet.`}
                {variants.length > 0 && <> <button type="button" className="market-link" onClick={() => choose(variants[0])}>Show the most common one</button></>}
                {!variants.length && server === "EU" && <> <button type="button" className="market-link" onClick={() => change("server", "NA")}>Show North America</button></>}</p>}
            </section>
          </div>
          <section className="item-offers" aria-labelledby="offers-title">
            <div className="item-heading"><h2 id="offers-title">For sale now</h2><Link to={search} className="market-link">Every trait and quality</Link></div>
            {listings.length ? <><MarketTable label="For sale now" items={listings} onOpen={setSelected} onPoint={setPointed} />
              {total > listings.length && <p className="market-detail-note">The {listings.length} cheapest of {total}.</p>}</>
              : <p className="market-detail-note">None for sale right now. <Link className="market-link" to={requestUrl({ ...shown, item_name: item.item_name }, server)}>Request it from other players</Link></p>}
          </section>
          {chosen && <section className="item-history" aria-labelledby="history-title">
            <h2 id="history-title">Price history</h2>
            <PriceGraph key={`${chosen.game_item_id}-${chosen.quality}-${chosen.trait_id}-${chosen.level}-${server}`} days={history} ignored={ignored} lines={lines} onLines={value => change("lines", linesToParam(value))} />
          </section>}
          {builds.length > 0 && <section className="item-builds" aria-labelledby="builds-title">
            <h2 id="builds-title">Used in these builds</h2>
            <ul>{builds.map(build => <li key={build.id}><Link to={`/builds/${build.id}`}>{build.title}</Link><small>{[build.class === "All" ? "Any class" : build.class, build.role, slotLabel(build.slot_name)].join(", ")}</small></li>)}</ul>
          </section>}
        </div>}
    </main>
    {selected && <RecoveryBoundary onClose={() => setSelected(null)}><MarketOfferDetails item={{ ...selected, ...chosen, server, item_metadata: item.item_metadata }} onItemPage onClose={() => setSelected(null)} /></RecoveryBoundary>}
  </div>;
}
