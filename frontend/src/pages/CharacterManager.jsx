import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { useAuth } from "@/context/AuthContext";
import { deleteCharacter, fetchCharacters } from "@/api/api";
import ClassEmblem from "@/components/ClassEmblem";
import { MarketSelect } from "@/components/MarketSelect";
import { useReturnPosition } from "@/hooks/useReturnPosition";
import { GameAccounts } from "@/components/character/GameAccounts";
import { ItemSlot } from "@/components/builds/GearSheet";
import { ALLIANCES, CLASSES, characterFacts, utcDate } from "@/lib/characters";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";
import "@/styles/build-page.css";
import "@/styles/characters.css";

/** What a character wears, in the order of the game's character window. */
function Worn({ gear = [] }) {
  const worn = gear.filter(({ item }) => item).length;
  if (!worn) return <p className="character-worn">No gear yet</p>;
  return <div className="character-worn"><span className="sr-only">Wears {worn} {worn === 1 ? "piece" : "pieces"}</span>
    <span className="gear-strip" aria-hidden="true">{gear.map(({ slot, item }) => <ItemSlot key={slot} item={item} size="strip" />)}</span></div>;
}

export default function CharacterManager() {
  useTitle("Characters");
  const { user, loading: checkingUser } = useAuth();
  const location = useLocation();
  const [characters, setCharacters] = useState(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ class: "", alliance: "" });
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    setError("");
    const result = await fetchCharacters();
    if (result?.success) setCharacters(result.characters);
    else setError(result?.error || "Check your connection and try again.");
  }, []);
  useEffect(() => {
    setCharacters(null);
    if (user) load();
  }, [user?.id, load]);

  const changed = () => { load(); setVersion(current => current + 1); };
  const remove = async character => {
    if (!window.confirm(`Remove ${character.name}? This also removes its gear and research from the site.`)) return;
    const result = await deleteCharacter(character.id);
    if (result?.success) changed();
    else setError(result?.error || "Couldn’t remove the character.");
  };
  const filtered = Boolean(filters.class || filters.alliance);
  const shown = (characters || []).filter(character => (!filters.class || character.class === filters.class)
    && (!filters.alliance || String(character.alliance) === filters.alliance));
  const remember = useReturnPosition(Boolean(characters));

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container market-desk">
      <div className="list-heading">
        <h1>Characters</h1>
        {user && <Link to="/traits" className="market-link">Trait research</Link>}
      </div>
      {!user ? !checkingUser && <div className="market-message"><h2>Sign in to see your characters</h2>
        <p>They come from the game, with their gear and trait research.</p>
        <Link to="/login" state={{ from: location }} className="market-secondary character-sign-in">Sign in</Link></div> : <>
        <GameAccounts version={version} onChange={changed}>
        {characters?.length > 1 && <section className="market-controls character-filters" aria-label="Filter characters">
          <MarketSelect label="Class" empty="Any" value={filters.class} options={CLASSES} onChange={value => setFilters({ ...filters, class: value })} />
          <MarketSelect label="Alliance" empty="Any" value={filters.alliance} options={ALLIANCES} onChange={alliance => setFilters({ ...filters, alliance })} />
        </section>}
        <div className="market-bar">
          <p className="market-status" role="status">{characters ? `${shown.length} ${shown.length === 1 ? "character" : "characters"}` : error ? "" : "Loading characters…"}</p>
          {filtered && <button type="button" className="market-link" onClick={() => setFilters({ class: "", alliance: "" })}>Clear filters</button>}
        </div>
        {error && <div role="alert" className="market-message"><h2>{characters ? "That didn’t work" : "Couldn’t load your characters"}</h2><p>{error}</p>
          <button className="market-secondary" onClick={load}>Try again</button></div>}
        {characters && (shown.length ? <ul className="character-list" aria-label="Characters">{shown.map(character => <li key={character.id}>
          <ClassEmblem name={character.class} /><div className="character-name"><Link id={`character-${character.id}`} to={`/characters/${character.id}`} onClick={() => remember(`character-${character.id}`)}>{character.name}</Link>
            <small>{characterFacts(character).join(", ")}</small></div>
          <Worn gear={character.gear} />
          <Link to={`/traits?character=${character.id}`} className="character-research" aria-label={`Trait research for ${character.name}`}>
            {character.research?.known > 0 ? <><span aria-hidden="true"><i style={{ width: `${100 * character.research.known / character.research.total}%` }} /></span>{character.research.known} of {character.research.total} traits</> : "Trait research"}</Link>
          <div className="character-sync"><small>{character.last_sync_at ? `Last sync ${utcDate(character.last_sync_at)?.toLocaleDateString()}` : "Never synced"}</small>
            <button type="button" className="market-link" aria-label={`Remove ${character.name}`} onClick={() => remove(character)}>Remove</button></div>
        </li>)}</ul> : !error && <div className="market-message"><h2>{filtered ? "No matching characters" : "No characters yet"}</h2>
          <p>{filtered ? "Remove a filter to see the rest." : "Play with the ESOTrade addon on and keep the scan uploader running. Your characters show up here after you log out or type /reloadui."}</p></div>)}
        </GameAccounts>
      </>}
    </main>
  </div>;
}
