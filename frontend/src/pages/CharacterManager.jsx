import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { PlaceholderRows } from "@/components/Results";
import { useTitle } from "@/hooks/useTitle";
import { useAuth } from "@/context/AuthContext";
import SignInFirst from "@/components/SignInFirst";
import { deleteCharacter, fetchCharacters } from "@/api/api";
import ClassEmblem from "@/components/ClassEmblem";
import { MarketSelect } from "@/components/MarketSelect";
import { useReturnPosition } from "@/hooks/useReturnPosition";
import AddCharacters from "@/components/character/AddCharacters";
import { GameAccounts } from "@/components/character/GameAccounts";
import { ItemSlot } from "@/components/builds/GearSheet";
import { ALLIANCES, CLASSES, characterFacts, classColor, utcDate } from "@/lib/characters";
import { seenLabel } from "@/components/MarketOffer";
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
  const { user } = useAuth();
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
  // A failed look says nothing, so the steps and a key made there stay on screen.
  const look = useCallback(async () => {
    const result = await fetchCharacters();
    if (result?.success) setCharacters(result.characters);
    setVersion(current => current + 1);
  }, []);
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
      {!user ? <SignInFirst title="Sign in to see your characters">They come from the game, with their gear and trait research.</SignInFirst> : <>
        <GameAccounts version={version} failed={Boolean(error)} onChange={changed} setup={characters && !characters.length && !error && <AddCharacters onReturn={look} />}>
        {characters?.length > 1 && <section className="market-controls character-filters" aria-label="Filter characters">
          <MarketSelect label="Class" empty="Any" value={filters.class} options={CLASSES} onChange={value => setFilters({ ...filters, class: value })} />
          <MarketSelect label="Alliance" empty="Any" value={filters.alliance} options={ALLIANCES} onChange={alliance => setFilters({ ...filters, alliance })} />
        </section>}
        <div className="market-bar">
          <p className="market-status" role="status">{characters ? `${shown.length} ${shown.length === 1 ? "character" : "characters"}` : error ? "" : "Loading characters…"}</p>
          {filtered && <button type="button" className="market-link" onClick={() => setFilters({ class: "", alliance: "" })}>Clear filters</button>}
        </div>
        {!characters && !error && <PlaceholderRows count={4} />}
        {error && <div role="alert" className="market-message"><h2>{characters ? "That didn’t work" : "Couldn’t load your characters"}</h2><p>{error}</p>
          <button className="market-secondary" onClick={load}>Try again</button></div>}
        {characters && (shown.length ? <ul className="character-list" aria-label="Characters">{shown.map(character => <li key={character.id} style={{ "--class": classColor(character.class) && `var(--${classColor(character.class)})` }}>
          <ClassEmblem name={character.class} /><div className="character-name"><Link id={`character-${character.id}`} to={`/characters/${character.id}`} onClick={() => remember(`character-${character.id}`)}>{character.name}</Link>
            <small>{characterFacts(character).join(", ")}</small></div>
          <Worn gear={character.gear} />
          <Link to={`/traits?character=${character.id}`} className="character-research" aria-label={`Trait research for ${character.name}`}>
            {character.research?.known > 0 ? <><span aria-hidden="true"><i style={{ width: `${100 * character.research.known / character.research.total}%` }} /></span>{character.research.known} of {character.research.total} traits</> : "Trait research"}</Link>
          <div className="character-sync">{character.last_sync_at && <small title={utcDate(character.last_sync_at)?.toLocaleString()}>Updated {seenLabel(utcDate(character.last_sync_at)).toLowerCase()}</small>}
            <button type="button" className="market-link" aria-label={`Remove ${character.name}`} onClick={() => remove(character)}>Remove</button></div>
        </li>)}</ul> : !error && <div className="market-message"><h2>No matching characters</h2>
          <p>Remove a filter to see the rest.</p></div>)}
        </GameAccounts>
      </>}
    </main>
  </div>;
}
