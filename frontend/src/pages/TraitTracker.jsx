import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { useAuth } from "@/context/AuthContext";
import { fetchCharacters, fetchCharacterTraits, fetchTraitMarketMatches } from "@/api/api";
import { MarketSelect } from "@/components/MarketSelect";
import { SearchField } from "@/components/SearchField";
import { useOrderFilters } from "@/hooks/useOrderFilters";
import { utcDate } from "@/lib/characters";
import { researchMarketplaceUrl } from "@/lib/marketplaceFilters";
import { gold, timeLeft } from "@/lib/requests";
import { traitEffect } from "@/lib/traits";
import { getEsoIconUrl } from "@/lib/utils";
import Gold from "@/components/Gold";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";
import "@/styles/characters.css";

const SERVERS = { NA: "North America", EU: "Europe" };
const TABS = { Blacksmithing: "Blacksmithing", Clothier: "Clothing", Woodworking: "Woodworking", Jewelry: "Jewelry" };
const WEAPONS = ["axe", "mace", "sword", "battle axe", "battleaxe", "maul", "greatsword", "dagger"];
const LIGHT = ["robe", "jerkin", "robe & jerkin", "shoes", "gloves", "hat", "breeches", "epaulets", "sash"];
const count = (lines, status) => lines.reduce((sum, line) => sum + line.traits.filter(trait => trait.research_status === status).length, 0);

function groupLines(craft, lines) {
  const split = (names, first, second) => {
    const inFirst = line => names.includes(line.equipment_type.toLowerCase());
    return [[first, lines.filter(inFirst)], [second, lines.filter(line => !inFirst(line))]];
  };
  const groups = craft === "Blacksmithing" ? split(WEAPONS, "Weapons", "Heavy armor") : craft === "Clothier" ? split(LIGHT, "Light armor", "Medium armor")
    : craft === "Woodworking" ? split(["shield"], "Shields", "Bows and staves").reverse() : [["Jewelry", lines]];
  return groups.filter(([, items]) => items.length);
}

function ResearchCell({ craft, line, trait, match, server }) {
  if (trait.research_status === "COMPLETED") return <td className="is-known">Known</td>;
  if (trait.research_status === "RESEARCHING") {
    const ends = utcDate(trait.completes_at);
    return <td className="is-active">Researching{ends && <small>{ends < Date.now() ? "Finished" : timeLeft(ends)}</small>}</td>;
  }
  const price = match?.cheapest_listing?.price;
  return <td><Link to={researchMarketplaceUrl(craft, line, trait.trait_name, server)}
    aria-label={`${line}, ${trait.trait_name}: not known, ${price ? `from ${gold(price)}` : "search listings"}`}>Not known{price && <small><Gold value={price} /></small>}</Link></td>;
}

function ResearchGrid({ craft, lines, matches, server }) {
  // Weapons, armor and jewelry have different traits, so each group has its own headings.
  const groups = groupLines(craft, lines);
  const traits = [...new Map(groups.flatMap(([, items]) => items[0].traits).map(trait => [trait.trait_name, trait])).values()];
  return <>
    <div className="research-scroll" role="region" aria-label={`${TABS[craft]} research`} tabIndex={0}>
      {groups.map(([title, items]) => <table key={title} className="research-grid">
        <caption><span>{title}, {count(items, "COMPLETED")} of {items.length * items[0].traits.length} known</span></caption>
        <thead><tr><th scope="col">Item</th>{items[0].traits.map(trait => <th key={trait.trait_id} scope="col">{trait.trait_name}</th>)}</tr></thead>
        <tbody>{items.map(line => <tr key={line.equipment_type}>
          <th scope="row">{line.equipment_type}<small>{count([line], "COMPLETED")} of {line.traits.length}</small></th>
          {items[0].traits.map(({ trait_id }) => {
            // Lines can list the same traits in a different order, so cells are found by trait.
            const trait = line.traits.find(other => other.trait_id === trait_id);
            return trait ? <ResearchCell key={trait_id} craft={craft} line={line.equipment_type} trait={trait} server={server}
              match={matches[`${line.equipment_type}/${trait_id}`]} /> : <td key={trait_id}>–</td>;
          })}
        </tr>)}</tbody>
      </table>)}
    </div>
    <details className="market-extra"><summary>What each trait does</summary>
      <dl className="trait-effects">{traits.map(trait => <div key={trait.trait_name}><dt>{trait.trait_name}</dt><dd>{traitEffect(trait.trait_name)}</dd></div>)}</dl></details>
  </>;
}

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
              <p className="research-total">{research.total_researched} of {research.total_traits} traits known ({research.completion_percentage}%){research.total_researching > 0 && `, ${research.total_researching} in progress`}</p>
              <div className="rb-order-tabs" role="group" aria-label="Craft">
                {Object.entries(TABS).map(([key, title]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => update({ tab: key })}>{title}</button>)}
                <button type="button" aria-pressed={tab === "items"} onClick={() => update({ tab: "items" })}>Items to research{market && !market.failed && ` (${market.available_matches_count})`}</button>
              </div>
              {tab !== "items" ? <ResearchGrid craft={tab} lines={lines} matches={matches} server={server} />
                : !market ? <p role="status" className="market-status">Loading prices…</p>
                  : market.failed ? <div role="alert" className="market-message"><h2>Couldn’t load prices</h2><button className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
                    : <ResearchItems matches={market.matches} search={search} onSearch={value => update({ search: value })} server={server} />}
            </>}
    </main>
  </div>;
}

export default TraitTracker;
