import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { X } from "lucide-react";
import Navbar from "@/components/ui/navbar";
import { useAuth } from "@/context/AuthContext";
import { createCharacter, deleteCharacter, fetchCharacters } from "@/api/api";
import { MarketSelect } from "@/components/MarketSelect";
import { CharacterDialog } from "@/components/character/CharacterDialog";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { ALLIANCES, CLASSES, utcDate } from "@/lib/characters";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";
import "@/styles/characters.css";

function AddCharacter({ onClose, onAdded }) {
  const dialog = useDialogFocus(true, onClose);
  const [form, setForm] = useState({ name: "", class: CLASSES[0], alliance: "1", level: "50" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = key => value => setForm(current => ({ ...current, [key]: value }));
  const save = async event => {
    event.preventDefault();
    setSaving(true);
    const result = await createCharacter({ ...form, name: form.name.trim(), alliance: Number(form.alliance), level: Number(form.level) });
    if (result?.success) return onAdded();
    setSaving(false);
    setError(result?.error || "Couldn’t add the character.");
  };
  return <div className="market-overlay"><div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Add character" className="market-dialog">
    <div className="market-dialog-heading"><h2>Add character</h2>
      <button type="button" className="market-icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
    <form className="character-form" onSubmit={save}>
      <label className="market-field"><span>Name</span><input className="market-input" required maxLength={60} value={form.name} onChange={event => set("name")(event.target.value)} /></label>
      <MarketSelect label="Class" value={form.class} options={CLASSES} onChange={set("class")} />
      <MarketSelect label="Alliance" value={form.alliance} options={ALLIANCES} onChange={set("alliance")} />
      <label className="market-field"><span>Level</span><input className="market-input" type="number" required min={1} max={50} value={form.level} onChange={event => set("level")(event.target.value)} /></label>
      <p>The addon fills in gear, research and Master Crafter status when you sync.</p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="market-secondary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
    </form>
  </div></div>;
}

export default function CharacterManager() {
  const { user, loading: checkingUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { characterId } = useParams();
  const [characters, setCharacters] = useState(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ class: "", alliance: "" });
  const [adding, setAdding] = useState(false);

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

  const remove = async character => {
    if (!window.confirm(`Remove ${character.name}? This also removes its gear and research from the site.`)) return;
    const result = await deleteCharacter(character.id);
    if (result?.success) load();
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
        {user && <button className="market-secondary" onClick={() => setAdding(true)}>Add character</button>}
      </div>
      {!user ? !checkingUser && <div className="market-message"><h2>Sign in to see your characters</h2>
        <p>The ESOTrade addon adds their gear and trait research.</p>
        <Link to="/login" state={{ from: location }} className="market-secondary character-sign-in">Sign in</Link></div> : <>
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
          <p>{filtered ? "Remove a filter to see the rest." : "Add one here, or sync with the ESOTrade addon."}</p></div>)}
      </>}
    </main>
    {user && characterId && <CharacterDialog key={characterId} id={characterId} onClose={close} />}
    {adding && <AddCharacter onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
  </div>;
}
