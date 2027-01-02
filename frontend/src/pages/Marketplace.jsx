import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { PlaceholderRows, Results, useLast, showListTop } from "@/components/Results";
import RecoveryBoundary from "@/components/RecoveryBoundary";
import SavedSearchesCard from "@/components/SavedSearchesCard";
import { MarketTable, MarketOfferDetails } from "@/components/MarketOffer";
import CategoryTabs from "@/components/CategoryTabs";
import ClosestNames from "@/components/ClosestNames";
import ItemSearch from "@/components/ItemSearch";
import { MarketSelect } from "@/components/MarketSelect";
import { useTheme } from "@/components/theme-provider";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { useMarketplaceFilters } from "@/hooks/useMarketplaceFilters";
import { useNeeded } from "@/hooks/useNeeded";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { MARKET_CATEGORIES, filterLabel, gearOptions, isGearCategory, normalizeMarketFilters, savedMarketFilters, hasMarketCriteria, dealLabel } from "@/lib/marketplaceFilters";
import { fetchTaxonomy, fetchMarketListings, fetchSavedSearches, createSavedSearch, setSavedSearchPinned, deleteSavedSearch } from "@/api/api";
import "@/styles/marketplace.css";

const SORTS = { newest: "Newest", price_asc: "Lowest price each", stack_asc: "Lowest total", price_desc: "Highest price each", stack_desc: "Highest total", value_index: "Best deals", trait_asc: "Trait, A to Z", trait_desc: "Trait, Z to A", rarity_desc: "Highest quality", rarity_asc: "Lowest quality" };
const QUALITY = { "1": "Normal", "2": "Fine", "3": "Superior", "4": "Epic", "5": "Legendary" };
const AGE = { "1": "Past day", "3": "Past 3 days", "7": "Past week", "14": "Past 2 weeks", "30": "Past 30 days" };
const HUBS = { Deshaan: "Mournhold", Stormhaven: "Wayrest", Grahtwood: "Elden Root", Vvardenfell: "Vivec City", Craglorn: "Belkarth", "Reaper's March": "Rawl'kha", Summerset: "Alinor", Blackwood: "Leyawiin", "West Weald": "Skingrad" };
const LABELS = { search: "Item name", category: "Category", subcategory: "Subcategory", trait: "Trait", rarity: "Quality", location: "Location", guild: "Guild", max_age: "Last seen", slot: "Slot", weapon: "Weapon", weight: "Weight", set: "Set" };
const MARKET_NAMES = { PC: "PC/Mac", PlayStation: "PlayStation", Xbox: "Xbox" };
const displayMarket = (platform, server) => MARKET_NAMES[platform] + " " + (server === "EU" ? "Europe" : "North America");
const sameOrder = (a, b) => a.length === b.length && a.every((item, index) => item.listing_id === b[index].listing_id);

function useMarketResults(query, page, size, refreshSeconds, updateFilters) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const replacePage = useRef(updateFilters);
  useEffect(() => { replacePage.current = updateFilters; }, [updateFilters]);
  useEffect(() => {
    if (!query) return;
    let active = true, timer;
    const reload = async () => {
      try {
        const result = await fetchMarketListings(JSON.parse(query));
        if (!active) return;
        if (result?.error || !Array.isArray(result?.listings) || !Number.isSafeInteger(result.total)) throw new Error("Invalid result");
        const lastPage = Math.max(1, Math.ceil(result.total / size));
        if (page > lastPage) {
          replacePage.current({ page: lastPage }, { replace: true });
          return;
        }
        setState(previous => {
          const reordered = previous.query === query && previous.result?.listings.length && !sameOrder(previous.result.listings, result.listings);
          return { query, result: reordered ? previous.result : result, pending: reordered ? result : null };
        });
      } catch {
        if (active) setState(previous => ({ ...(previous.query === query ? previous : {}), query, error: true }));
      } finally {
        if (active && refreshSeconds !== "off") timer = setTimeout(reload, Number(refreshSeconds) * 1000);
      }
    };
    reload();
    return () => { active = false; clearTimeout(timer); };
  }, [query, page, size, attempt, refreshSeconds]);
  const retry = () => {
    setState(previous => ({ ...previous, error: false }));
    setAttempt(value => value + 1);
  };
  const apply = () => setState(previous => ({ query, result: previous.pending }));
  return { ...(state.query === query ? state : {}), retry, apply };
}

export default function Marketplace() {
  const theme = useTheme();
  const { user } = useAuth();
  const { itemsPerPage, layoutMode, autoRefreshInterval, defaultMinDealScore } = useSettings();
  const { filters, updateFilters } = useMarketplaceFilters({ ...theme, defaultMinDealScore });
  const about = filters.search || filters.set || filters.category || filters.guild;
  useTitle(about ? `${about} prices` : "Prices");
  const navigate = useNavigate(), location = useLocation();
  const [advanced, setAdvanced] = useState(false);
  const [draft, setDraft] = useState(filters.search);
  const [submittedSearch, setSubmittedSearch] = useState(filters.search);
  if (submittedSearch !== filters.search) {
    setSubmittedSearch(filters.search);
    setDraft(filters.search);
  }
  const [taxonomy, setTaxonomy] = useState({});
  const [selection, setSelection] = useState(null);
  const [savedPanel, setSavedPanel] = useState("");
  const [saved, setSaved] = useState({ list: [] });
  const [mutating, setMutating] = useState(false);
  const savedRef = useDialogFocus(Boolean(savedPanel), () => setSavedPanel(""));
  const currentUser = useRef(user?.id);
  currentUser.current = user?.id;
  const supported = filters.server === "NA" && filters.platform === "PC";
  const size = Number(itemsPerPage);
  const priorSize = useRef(size);
  const resizing = priorSize.current !== size && filters.page > 1;
  useEffect(() => {
    priorSize.current = size;
    if (resizing) updateFilters({ page: 1 }, { replace: true });
  }, [size, resizing, updateFilters]);
  const params = { limit: size, offset: (filters.page - 1) * size, server: filters.server, platform: filters.platform, sort: filters.sort };
  for (const key of Object.keys(LABELS)) if (filters[key]) params[key] = filters[key];
  if (filters.deals) params.min_value_index = Number(filters.min_value_index);
  const query = supported && !resizing ? JSON.stringify(params) : "";
  const { result, error, pending, retry, apply } = useMarketResults(query, filters.page, size, autoRefreshInterval, updateFilters);
  const loading = Boolean(query) && !result && !error;
  const last = useLast(result);
  const shown = result || (loading && last?.total ? last : null);
  const totalPages = shown ? Math.max(1, Math.ceil(shown.total / size)) : 1;
  const userId = user?.id;
  const needed = useNeeded(supported ? userId : null, filters.server);
  useEffect(() => {
    let active = true;
    fetchTaxonomy().then(data => { if (active && data) setTaxonomy(data); }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    if (!userId) return;
    setSaved({ userId, list: [], loading: true });
    fetchSavedSearches().then(response => {
      if (active) setSaved({ userId, list: response.saved_searches || [], error: response.success ? "" : "Couldn't load saved searches." });
    }).catch(() => { if (active) setSaved({ userId, list: [], error: "Couldn't load saved searches." }); });
    return () => { active = false; };
  }, [userId]);
  const savedForUser = saved.userId === userId ? saved : { list: [] };
  const login = () => navigate("/login", { state: { from: location } });
  const saveOrOpen = mode => { if (userId) setSavedPanel(mode); else login(); };
  async function changeSaved(operation, onSuccess) {
    setMutating(true);
    try {
      const response = await operation();
      if (!response.success) throw new Error(response.error);
      if (currentUser.current === userId) onSuccess(response);
      return true;
    } catch (failure) {
      if (currentUser.current === userId) setSaved(last => ({ ...last, error: failure.message || "Couldn't update your saved search." }));
      return false;
    } finally { setMutating(false); }
  }
  function applySaved(preset) {
    const raw = preset.filter_params || {};
    const restored = normalizeMarketFilters(raw, { min_value_index: defaultMinDealScore });
    if (!hasMarketCriteria(restored) && !Object.hasOwn(raw, "search")) restored.search = preset.name;
    setDraft(restored.search);
    updateFilters({ ...restored, page: 1 }, { reset: true });
    setSavedPanel("");
  }
  const filterChips = Object.entries(LABELS).filter(([key]) => filters[key]);
  const hiddenFilters = filterChips.filter(([key]) => key !== "search" && key !== "category").length + (filters.deals ? 1 : 0);
  /** A filter for gear, left out where the category has nothing of the kind. */
  function gearFilter(label, key) {
    const options = gearOptions(key, filters);
    return Object.keys(options).length > 0 && <MarketSelect label={label} empty="Any" value={filters[key]} options={options} onChange={value => updateFilters({ [key]: value })} />;
  }
  const chipText = key => (key === "rarity" ? QUALITY[filters[key]] : key === "max_age" ? AGE[filters[key]] : ["slot", "weight", "weapon"].includes(key) ? filterLabel(filters[key]) : filters[key]);
  function clearField(key) {
    const patch = { [key]: "" };
    if (key === "category") Object.assign(patch, { subcategory: "", slot: "", weight: "", weapon: "" });
    updateFilters(patch);
  }
  const reset = () => updateFilters({ server: filters.server, platform: filters.platform }, { reset: true });
  const threshold = Number(filters.min_value_index || defaultMinDealScore);
  const market = displayMarket(filters.platform, filters.server);
  useEffect(() => { setSelection(null); }, [query]);
  const selected = selection?.query === query && selection.item;
  const latestSelection = (pending || result)?.listings.find(item => selected && item.listing_id === selected.listing_id);
  return <div className="exchange-page exchange-marketplace">
    <Navbar />
    <main className="exchange-container market-desk">
      <h1 className="sr-only">Prices</h1>
      <CategoryTabs value={filters.category} categories={Object.keys(taxonomy).length ? Object.keys(taxonomy) : MARKET_CATEGORIES}
        onChange={category => updateFilters({ category, subcategory: "", slot: "", weight: "", weapon: "", ...(!gearOptions("trait", { category })[filters.trait] && { trait: "" }), ...(!isGearCategory(category) && { set: "" }) })} />
      <section aria-label="Search listings" className="market-controls">
        <form role="search" className="market-search-form" onSubmit={event => {
          event.preventDefault();
          setDraft(draft.trim());
          updateFilters({ search: draft.trim() });
        }}>
          <label htmlFor="market-query">Item or set name</label>
          <ItemSearch id="market-query" name="search" value={draft} onChange={setDraft} server={filters.server} suggest={filters.platform === "PC"} />
        </form>
        <MarketSelect label="Server" value={filters.platform + "-" + filters.server}
          options={Object.fromEntries(Object.keys(MARKET_NAMES).flatMap(platform => ["NA","EU"].map(server => [platform + "-" + server, displayMarket(platform, server)])))}
          onChange={value => { const [platform, server] = value.split("-"); updateFilters({ platform, server }); }} />
        <MarketSelect label="Sort" value={filters.sort} options={SORTS} onChange={sort => updateFilters({ sort })} />
        <button type="button" aria-expanded={advanced} aria-controls="market-advanced" className="market-secondary market-filter-toggle" onClick={() => setAdvanced(!advanced)}>
          Filters{hiddenFilters > 0 && ` (${hiddenFilters})`}</button>
      </section>
      {advanced && <div className="market-advanced" id="market-advanced">
        <MarketSelect label="Subcategory" empty="Any" value={filters.subcategory} options={taxonomy[filters.category] || []} disabled={!filters.category} onChange={subcategory => updateFilters({ subcategory, slot: "", weight: "", weapon: "" })} />
        {gearFilter("Trait", "trait")}
        <MarketSelect label="Quality" empty="Any" value={filters.rarity} options={QUALITY} onChange={rarity => updateFilters({ rarity })} />
        <MarketSelect label="Location" empty="Any" value={filters.location} options={HUBS} onChange={location => updateFilters({ location })} />
        <MarketSelect label="Last seen" empty="Any time" value={filters.max_age} options={AGE} onChange={max_age => updateFilters({ max_age })} />
        {gearFilter("Slot", "slot")}{gearFilter("Weight", "weight")}{gearFilter("Weapon", "weapon")}
        {(isGearCategory(filters.category) || filters.set) && <form className="market-set-form" onSubmit={event => { event.preventDefault(); updateFilters({ set: new FormData(event.currentTarget).get("set") }); }}>
          <label className="market-field"><span>Set name</span><input className="market-input" name="set" maxLength={160} key={filters.set} defaultValue={filters.set} /></label><button className="market-link">Apply set</button></form>}
        <label className="market-check"><input type="checkbox" checked={filters.deals} onChange={event => updateFilters({ deals: event.target.checked, min_value_index: String(threshold) })} />Deals only ({dealLabel(threshold)})</label>
      </div>}
      <div className="market-bar">
        <p className="market-status" role="status">{!supported ? "" : result ? `${result.total.toLocaleString()} ${result.total === 1 ? "listing" : "listings"}` : error ? "" : "Loading listings…"}</p>
        {(filterChips.length > 0 || filters.deals || filters.sort !== "newest") && <div className="market-chips" aria-label="Active filters">
          {filterChips.map(([key, label]) => <button key={key} type="button" onClick={() => clearField(key)}>{label}: {chipText(key)}<X size={12} aria-hidden="true" /><span className="sr-only">, remove filter</span></button>)}
          {filters.deals && <button type="button" onClick={() => updateFilters({ deals: false })}>Deals only<X size={12} aria-hidden="true" /><span className="sr-only">, remove filter</span></button>}
          <button type="button" className="market-link" onClick={reset}>Clear filters</button>
        </div>}
        <div className="market-save-actions">
          <button type="button" className="market-link" onClick={() => saveOrOpen("save")}>Save this search</button>
          {userId && <button type="button" className="market-link" onClick={() => saveOrOpen("list")}>Saved searches</button>}
        </div>
      </div>
      {!supported ? <section className="market-message" role="status"><h2>No {market} listings yet</h2>
        <p>Only PC/Mac North America has listings so far.</p><button className="market-secondary" onClick={() => updateFilters({ platform: "PC", server: "NA" })}>Show North America</button></section>
      : <section aria-label="Listings" id="offers">
        {error && <div role="alert" className="market-message"><h2>Couldn’t load listings</h2><p>{result ? "These are the last results that loaded." : "Check your connection and try again."}</p><button className="market-secondary" onClick={retry}>Try again</button></div>}
        {pending && <button className="market-secondary market-update" onClick={apply}>Show new results</button>}
        {loading && !shown && <PlaceholderRows />}
        {shown && (shown.total ? <>
          <Results loading={loading}><MarketTable label="Listings" items={shown.listings} compact={layoutMode === "compact"} sort={filters.sort} onSort={sort => updateFilters({ sort })}
            needed={needed} onOpen={item => setSelection({ item, query })} /></Results>
          {totalPages > 1 && <nav className="market-pager" aria-label="Result pages">
            <button disabled={filters.page <= 1} aria-label="Go to previous page" onClick={event => { updateFilters({ page: filters.page - 1 }); showListTop(event); }}>Previous</button>
            <span>Page {filters.page} of {totalPages}</span>
            <button disabled={filters.page >= totalPages} aria-label="Go to next page" onClick={event => { updateFilters({ page: filters.page + 1 }); showListTop(event); }}>Next</button></nav>}
        </> : <div className="market-message" role="status"><h2>{filterChips.length || filters.deals ? "No matches" : "No listings yet"}</h2>
          <p>{filterChips.length || filters.deals ? "Try another name or remove a filter." : "Listings show up here after a player shares a guild trader visit."}</p>
          {filters.search && <ClosestNames words={filters.search} server={filters.server} />}</div>)}
      </section>}
    </main>
    {selected && <RecoveryBoundary onClose={() => setSelection(null)}>
      <MarketOfferDetails item={latestSelection || selected} changed={!latestSelection} onClose={() => setSelection(null)} /></RecoveryBoundary>}
    {savedPanel && userId && <div className="market-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setSavedPanel(""); }}>
      <section className="market-dialog" role="dialog" aria-modal="true" aria-label={savedPanel === "save" ? "Save this search" : "Saved searches"} ref={savedRef} tabIndex={-1}>
        <SavedSearchesCard mode={savedPanel} suggestedName={[...filterChips.map(([key]) => chipText(key)), filters.deals && "deals"].filter(Boolean).join(", ")} user={user} searches={savedForUser.list} isLoading={savedForUser.loading} isMutating={mutating} error={savedForUser.error}
          onClose={() => setSavedPanel("")} onLogin={login} onApply={applySaved}
          onSave={name => changeSaved(() => createSavedSearch(name, savedMarketFilters(filters)), response => {
            setSaved(last => ({ userId, list: [response.saved_search, ...last.list] })); setSavedPanel("list");
          })}
          onTogglePin={preset => changeSaved(() => setSavedSearchPinned(preset.id, !preset.is_pinned), response => {
            setSaved(last => ({ userId, list: last.list.map(item => item.id === preset.id ? response.saved_search : item).sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.id - a.id) }));
          })}
          onDelete={preset => { if (window.confirm(`Delete “${preset.name}”?`)) changeSaved(() => deleteSavedSearch(preset.id), () => setSaved(last => ({ userId, list: last.list.filter(item => item.id !== preset.id) }))); }} />
      </section>
    </div>}
  </div>;
}
