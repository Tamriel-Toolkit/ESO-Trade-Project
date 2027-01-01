import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import Navbar from "@/components/ui/navbar";
import { useAuth } from "@/context/AuthContext";
import { deleteCharacter, fetchCharacters } from "@/api/api";
import { MarketSelect } from "@/components/MarketSelect";
import { CharacterDialog } from "@/components/character/CharacterDialog";
import { GameAccounts } from "@/components/character/GameAccounts";
import { ALLIANCES, CLASSES, utcDate } from "@/lib/characters";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";
import "@/styles/characters.css";

export default function CharacterManager() {
  const { user, loading: checkingUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { characterId } = useParams();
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
  const close = () => (location.state?.fromList ? navigate(-1) : navigate("/characters", { replace: true }));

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
        {characters && (shown.length ? <table role="table" className="market-table is-characters" aria-label="Characters">
          <thead role="rowgroup"><tr role="row">{[["name", "Name"], ["class", "Class"], ["level", "Level"], ["alliance", "Alliance"], ["seen", "Last sync"]].map(([key, title]) =>
            <th key={key} role="columnheader" scope="col" className={`cell-${key}`}>{title}</th>)}
            <th role="columnheader" scope="col" className="cell-action"><span className="sr-only">Remove</span></th></tr></thead>
          <tbody role="rowgroup">{shown.map(character => <tr role="row" key={character.id}>
            <td role="cell" className="cell-name"><Link className="row-open" to={`/characters/${character.id}`} state={{ fromList: true }}>{character.name}</Link>
              {Boolean(character.master_crafter_unlocked) && <small>Master Crafter</small>}</td>
            <td role="cell" className="cell-class">{character.class || "–"}</td>
            <td role="cell" className="cell-level">{character.level || "–"}</td>
            <td role="cell" className="cell-alliance">{ALLIANCES[character.alliance] || "–"}</td>
            <td role="cell" className="cell-seen">{utcDate(character.last_sync_at)?.toLocaleDateString() || "Never"}</td>
            <td role="cell" className="cell-action"><button type="button" className="market-link" aria-label={`Remove ${character.name}`} onClick={() => remove(character)}>Remove</button></td>
          </tr>)}</tbody>
        </table> : !error && <div className="market-message"><h2>{filtered ? "No matching characters" : "No characters yet"}</h2>
          <p>{filtered ? "Remove a filter to see the rest." : "Play with the ESOTrade addon on and keep the scan uploader running. Your characters show up here after you log out or type /reloadui."}</p></div>)}
        </GameAccounts>
      </>}
    </main>
    {user && characterId && <CharacterDialog key={characterId} id={characterId} onClose={close} />}
  </div>;
}
