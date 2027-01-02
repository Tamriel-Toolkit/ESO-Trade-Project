import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { useAuth } from "@/context/AuthContext";
import { fetchCharacters, fetchCharacterTraits, fetchTraitMarketMatches } from "@/api/api";
import ResearchGrid from "@/components/character/ResearchGrid";
import { MarketSelect } from "@/components/MarketSelect";
import { SearchField } from "@/components/SearchField";
import { useOrderFilters } from "@/hooks/useOrderFilters";
import { researchMarketplaceUrl } from "@/lib/marketplaceFilters";
import { getEsoIconUrl } from "@/lib/utils";
import Gold from "@/components/Gold";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";
import "@/styles/characters.css";

const SERVERS = { NA: "North America", EU: "Europe" };
const TABS = { Blacksmithing: "Blacksmithing", Clothier: "Clothing", Woodworking: "Woodworking", Jewelry: "Jewelry" };

function ResearchItems({ matches, search, onSearch, server }) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = matches.filter(({ cheapest_listing: listing, ...match }) => listing && words.every(word =>
    [match.crafting_type, match.equipment_type, match.trait_name, listing.item_name, listing.guild_name, listing.location].join(" ").toLowerCase().includes(word)));
  return <>
    <section className="market-controls character-filters" aria-label="Search items"><SearchField label="Item, trait or place" value={search} onSearch={onSearch} delay={150} /></section>
    <div className="market-bar"><p className="market-status" role="status">{found.length} {found.length === 1 ? "trait" : "traits"} for sale</p></div>
    {found.length ? <table role="table" className="market-table is-research" aria-label="Items to research">
      <thead role="rowgroup"><tr role="row">{[["item", "Item"], ["trait", "Research"], ["unit", "Lowest price"], ["guild", "Guild and location"]].map(([key, title]) =>
        <th key={key} role="columnheader" scope="col" className={`cell-${key}`}>{title}</th>)}</tr></thead>
      <tbody role="rowgroup">{found.map(({ cheapest_listing: listing, ...match }) => <tr role="row" key={`${match.equipment_type}/${match.trait_id}`}>
        <td role="cell" className="cell-item"><span className="market-art" aria-hidden="true">{listing.icon_url &&
          <img src={getEsoIconUrl(listing.icon_url)} alt="" loading="lazy" onError={event => { event.target.style.display = "none"; }} />}</span>
          <Link className={`row-open quality-${listing.quality || 1}`} to={researchMarketplaceUrl(match.crafting_type, match.equipment_type, match.trait_name, server)}>{listing.item_name}</Link></td>
        <td role="cell" className="cell-trait">{match.equipment_type}, {match.trait_name}</td>
        <td role="cell" className="cell-unit"><Gold value={listing.price} /></td>
        <td role="cell" className="cell-guild">{listing.guild_name || "Unknown guild"}<small>{listing.location || "Unknown location"}</small></td>
      </tr>)}</tbody>
    </table> : <div className="market-message"><h2>{search ? "No matches" : "Nothing for sale"}</h2>
      <p>{search ? "Try another item, trait or place." : `No trait you still need is listed on ${SERVERS[server]} right now.`}</p></div>}
  </>;
}

export function TraitTracker() {
  useTitle("Trait research");
  const { user, loading: checkingUser } = useAuth();
  const location = useLocation();
  const [{ server, tab, search }, update] = useOrderFilters({ server: Object.keys(SERVERS), tab: [...Object.keys(TABS), "items"] });
  const params = new URLSearchParams(location.search);
  const [characters, setCharacters] = useState(null);
  const [research, setResearch] = useState(null);
  const [market, setMarket] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const selected = characters?.find(character => String(character.id) === params.get("character")) || characters?.[0];

  useEffect(() => {
    let active = true;
    setCharacters(null);
    setError("");
    if (user) fetchCharacters().then(result => {
      if (!active) return;
      if (result?.success) setCharacters(result.characters);
      else setError(result?.error || "Check your connection and try again.");
    });
    return () => { active = false; };
  }, [user?.id, attempt]);

  useEffect(() => {
    let active = true;
    setResearch(null);
    if (selected) fetchCharacterTraits(selected.id).then(result => {
      if (!active) return;
      if (result?.success) setResearch(result);
      else setError(result?.error || "Check your connection and try again.");
    });
    return () => { active = false; };
  }, [selected?.id, attempt]);

  // Prices are an extra. The grid still works when they can't be loaded.
  useEffect(() => {
    let active = true;
    setMarket(null);
    if (selected) fetchTraitMarketMatches(selected.id, { server, limitPerTrait: 1 }).then(result => { if (active) setMarket(result?.success ? result : { failed: true, matches: [] }); });
    return () => { active = false; };
  }, [selected?.id, server, attempt]);

  const matches = Object.fromEntries((market?.matches || []).map(match => [`${match.equipment_type}/${match.trait_id}`, match]));
  const lines = research?.disciplines.find(discipline => discipline.crafting_type === tab)?.lines || [];

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container market-desk">
      <div className="list-heading"><h1>Trait research</h1>{user && <Link to="/characters" className="market-link">Characters</Link>}</div>
      {!user ? !checkingUser && <div className="market-message"><h2>Sign in to see your research</h2>
        <p>The ESOTrade addon adds what each character knows.</p>
        <Link to="/login" state={{ from: location }} className="market-secondary character-sign-in">Sign in</Link></div>
        : error ? <div role="alert" className="market-message"><h2>Couldn’t load your research</h2><p>{error}</p>
          <button className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
          : characters && !characters.length ? <div className="market-message"><h2>No characters yet</h2><p>Add a character, or sync with the ESOTrade addon.</p>
            <Link to="/characters" className="market-secondary character-sign-in">Characters</Link></div>
            : !research ? <p role="status" className="market-status">Loading research…</p> : <>
              <section className="market-controls character-filters" aria-label="Character and server">
                <MarketSelect label="Character" value={String(selected.id)} options={Object.fromEntries(characters.map(character => [character.id, character.name]))} onChange={character => update({ character })} />
                <MarketSelect label="Server" value={server} options={SERVERS} onChange={value => update({ server: value })} />
              </section>
              <div className="research-total"><p><b>{research.total_researched}</b> of {research.total_traits} traits known{research.total_researching > 0 && `, ${research.total_researching} in progress`}</p>
                <span aria-hidden="true"><i style={{ width: `${research.completion_percentage}%` }} /></span></div>
              <div className="rb-order-tabs" role="group" aria-label="Craft">
                {Object.entries(TABS).map(([key, title]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => update({ tab: key })}>{title}</button>)}
                <button type="button" aria-pressed={tab === "items"} onClick={() => update({ tab: "items" })}>Items to research{market && !market.failed && ` (${market.available_matches_count})`}</button>
              </div>
              {tab !== "items" ? <ResearchGrid craft={tab} title={TABS[tab]} lines={lines} matches={matches} server={server} />
                : !market ? <p role="status" className="market-status">Loading prices…</p>
                  : market.failed ? <div role="alert" className="market-message"><h2>Couldn’t load prices</h2><button className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
                    : <ResearchItems matches={market.matches} search={search} onSearch={value => update({ search: value })} server={server} />}
            </>}
    </main>
  </div>;
}

export default TraitTracker;
