import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import { createCustomBuild, fetchBuildById, fetchCharacterProfile, fetchCharacters, fetchSets, resolveSetItem, updateBuild } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { useUnsaved } from "@/hooks/useUnsaved";
import { useTint } from "@/components/Backdrop";
import { classColor } from "@/lib/characters";
import { MarketSelect } from "@/components/MarketSelect";
import { ItemSlot } from "@/components/builds/GearSheet";
import { SetPicker } from "@/components/builds/SetPicker";
import SignInFirst from "@/components/SignInFirst";
import { forgetMarks } from "@/lib/shoppingMemory";
import { buildSets } from "@/lib/gear";
import { CLASSES, EMPTY_DRAFT, ENCHANTMENTS, ROLES, SLOTS, TRAITS, WEIGHTS, buildPayload, changedSlots, draftFromBuild, isBlocked, isEmpty, loadDraft, moreSlots, newPiece, pieceKind, piecesFromCharacter, saveDraft, setFits, weaponChange, weaponsFor } from "@/lib/buildDraft";
import "@/styles/marketplace.css";
import "@/styles/build-page.css";
import "@/styles/build-editor.css";

const NOT_LOADED = "Couldn’t load that build.";
const GROUPS = [["Armor", "armor"], ["Jewelry", "jewelry"], ["Weapons", "weapon"]];

function PieceRow({ slot, order, piece, set, weights, blocked, onPick, onChange, onClear }) {
  const kind = pieceKind(slot, piece?.weapon_type);
  const select = (name, key, options) => <select className="market-input" aria-label={`${slot.label} ${name}`} value={piece[key]} onChange={event => onChange({ [key]: event.target.value })}>
    {[...new Set([...options, piece[key]])].map(option => <option key={option}>{option}</option>)}</select>;
  if (blocked) return <li className="editor-row is-blocked"><ItemSlot size="tile-small" /><p><small>{slot.label}</small>Not used with a two-handed weapon</p></li>;
  return <li className={piece ? "editor-row" : "editor-row is-empty"} style={{ "--order": order }}>
    <ItemSlot key={piece?.item_icon} item={piece} size="tile-small" />
    <button type="button" id={`slot-${slot.slot_id}`} className="editor-set" onClick={onPick} aria-label={piece ? undefined : `Choose a set for ${slot.label}`}>
      <small>{slot.label}{piece && <span className="sr-only">, </span>}</small><span className={piece && `quality-${piece.quality}`}>{piece ? piece.set_name : "Choose a set"}</span>{piece && set && !setFits(set, slot) ? <small className="editor-error">This set has no piece here</small> : piece?.is_tradeable === 0 && <small>Can’t be bought</small>}{piece && <span className="sr-only">, change set</span>}</button>
    {piece && <>
      {slot.kind === "armor" ? select("weight", "armor_weight", weights) : slot.kind === "weapon" ? select("weapon", "weapon_type", weaponsFor(slot, set)) : <span className="editor-gap" />}
      {select("trait", "trait_name", TRAITS[kind])}
      <input className="market-input" aria-label={`${slot.label} enchantment`} list={`enchantments-${kind}`} placeholder="Enchantment" maxLength={120} value={piece.enchantment} onChange={event => onChange({ enchantment: event.target.value })} />
      <button type="button" className="market-icon-button" aria-label={`Clear ${slot.label}`} onClick={onClear}><X size={18} /></button>
    </>}
  </li>;
}

/** A new build, or with a build in the address, a change to one the person made. */
export default function BuildEditor() {
  const { buildId } = useParams();
  useTitle(buildId ? "Edit build" : "New build");
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState(buildId ? EMPTY_DRAFT : loadDraft);
  const [original, setOriginal] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [sets, setSets] = useState(null);
  const [setsFailed, setSetsFailed] = useState(false);
  const [characters, setCharacters] = useState([]);
  const [picking, setPicking] = useState(null);
  const [errors, setErrors] = useState({});
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [filling, setFilling] = useState(true); // Many slots at once, which fill one after the other.
  const titleRef = useRef(null);
  const saved = useRef(false);

  useTint(classColor(draft.class));
  useEffect(() => { if (!buildId && !saved.current) saveDraft(draft); }, [draft]);
  const loadSets = useCallback(() => {
    setSetsFailed(false);
    fetchSets({ limit: 1000 }).then(result => { if (result?.success) setSets(result.sets); else setSetsFailed(true); });
  }, []);
  useEffect(loadSets, [loadSets]);
  useEffect(() => {
    let active = true;
    setCharacters([]);
    if (user) fetchCharacters().then(result => { if (active) setCharacters(result?.characters || []); }).catch(() => {});
    return () => { active = false; };
  }, [user?.id]);

  // The build to change, or the one a new build starts from.
  const source = buildId || params.get("from");
  useEffect(() => {
    if (!source) return undefined;
    let active = true;
    setOriginal(null);
    fetchBuildById(source).catch(() => null).then(result => {
      if (!active) return;
      const build = result?.success && result.build;
      if (buildId) {
        setOriginal(build || { error: result?.error === "Build not found." ? "missing" : "failed" });
        if (build) setDraft(draftFromBuild(build));
        return;
      }
      const gone = result?.error === "Build not found.";
      if (!build && !gone) { setNote(NOT_LOADED); return; }
      setParams({}, { replace: true });
      if (gone) setNote("That build was deleted.");
      else if (isEmpty(loadDraft()) || window.confirm(`Replace your unfinished build with ${build.title}?`)) {
        setDraft({ ...draftFromBuild(build), description: "" });
        setNote(`Started from ${build.title}. Change what you like and save it as your own.`);
      }
    });
    return () => { active = false; };
  }, [source, attempt]);

  // A new build is kept on this device anyway.
  const editing = Boolean(buildId && original && !original.error);
  useUnsaved(`build ${buildId}`, user?.id, editing ? draft : null, setDraft, editing);

  const change = patch => { setDraft(current => ({ ...current, ...patch })); setErrors({}); };
  const changePiece = (id, patch) => setDraft(current => (current.pieces[id] ? { ...current, pieces: { ...current.pieces, [id]: { ...current.pieces[id], ...patch } } } : current));

  // The exact piece, for its name and art. Ignored if the choice has changed since.
  async function resolve(slot, piece) {
    const result = await resolveSetItem({ set: piece.set_name, slot_id: slot.slot_id, slot_name: slot.slot_name, weight: piece.armor_weight, weapon: piece.weapon_type });
    if (!result?.success || !result.item_name) return;
    setDraft(current => {
      const now = current.pieces[slot.slot_id];
      if (!now || ["set_name", "armor_weight", "weapon_type"].some(key => now[key] !== piece[key])) return current;
      return { ...current, pieces: { ...current.pieces, [slot.slot_id]: { ...now, item_name: result.item_name, item_icon: result.item_icon || now.item_icon, game_item_id: result.game_item_id,
        ...(slot.kind === "armor" && result.effective_weight ? { armor_weight: result.effective_weight } : {}) } } };
    });
  }
  function pick(slots, set) {
    const pieces = { ...draft.pieces };
    for (const slot of slots) pieces[slot.slot_id] = newPiece(slot, set, pieces);
    change({ pieces });
    setFilling(false);
    setPicking(null);
    for (const slot of slots) resolve(slot, pieces[slot.slot_id]);
  }
  function edit(slot, change) {
    const patch = change.weapon_type ? weaponChange(slot, draft.pieces[slot.slot_id], change.weapon_type, draft.pieces) : change;
    changePiece(slot.slot_id, patch);
    if (patch.armor_weight || patch.weapon_type) resolve(slot, { ...draft.pieces[slot.slot_id], ...patch });
  }
  function clear(slot) {
    const { [slot.slot_id]: _, ...pieces } = draft.pieces;
    change({ pieces });
    document.getElementById(`slot-${slot.slot_id}`)?.focus();
  }

  const copyGear = useCallback(async character => {
    const result = await fetchCharacterProfile(character.id);
    if (!result?.success) { setNote(`Couldn’t load ${character.name}’s gear.`); return; }
    const { pieces, left } = piecesFromCharacter(result.slots || [], sets);
    const count = Object.keys(pieces).length;
    if (!count) { setNote(`${character.name} wears no set pieces.`); return; }
    setFilling(true);
    setDraft(current => ({ ...current, pieces, class: CLASSES.includes(character.class) ? character.class : current.class }));
    setErrors({});
    setNote(`Copied ${count} ${count === 1 ? "piece" : "pieces"} from ${character.name}.${left ? ` ${left} without a set ${left === 1 ? "was" : "were"} left out.` : ""}`);
  }, [sets]);
  const replaceWith = character => {
    if (!Object.keys(draft.pieces).length || window.confirm(`Replace the gear below with what ${character.name} wears?`)) copyGear(character);
  };
  // A link from a character's page starts with its gear.
  const from = characters.find(({ id }) => String(id) === params.get("character"));
  useEffect(() => {
    if (!from || !sets) return;
    setParams({}, { replace: true });
    replaceWith(from);
  }, [from?.id, sets]);

  function discard() {
    if (!window.confirm("Discard this draft?")) return;
    setDraft(EMPTY_DRAFT);
    setErrors({});
    setNote("");
  }
  async function save(event) {
    event.preventDefault();
    const payload = buildPayload(draft);
    const problems = { title: !payload.title && "Enter a title.", gear: !payload.items.length && "Choose a set for at least one slot." };
    if (problems.title || problems.gear) {
      setErrors(problems);
      if (problems.title) titleRef.current.focus(); else document.getElementById("slot-0").focus();
      return;
    }
    setSaving(true);
    const result = await (buildId ? updateBuild(buildId, payload) : createCustomBuild(payload));
    setSaving(false);
    if (!result?.success) { setErrors({ save: result?.error || (buildId ? "Couldn’t save the build." : "Couldn’t save the build. Your draft is kept.") }); return; }
    if (buildId) {
      forgetMarks(user.id, buildId, changedSlots(draftFromBuild(original).pieces, draft.pieces));
      navigate(`/builds/${buildId}`, { replace: true });
      return;
    }
    saved.current = true;
    saveDraft(EMPTY_DRAFT);
    navigate(`/builds/${result.build_id}`, { replace: true });
  }

  const chosen = SLOTS.filter(slot => draft.pieces[slot.slot_id] && !isBlocked(slot, draft.pieces));
  const places = SLOTS.filter(slot => !isBlocked(slot, draft.pieces)).length;
  const counts = buildSets(chosen.map(slot => ({ ...draft.pieces[slot.slot_id], slot_id: slot.slot_id })));
  const used = counts.map(set => set.name);
  const setOf = piece => sets?.find(set => set.name === piece?.set_name);

  const mine = original && !original.is_curated && original.user_id === user?.id;
  const waiting = <p role="status">Loading build…</p>;
  const problem = !buildId ? null : !user ? <SignInFirst title="Sign in to edit this build" waiting={waiting} /> : !original ? waiting
    : original.error ? <div role="alert" className="market-message"><h2>{original.error === "missing" ? "No such build" : "Couldn’t open this build"}</h2>
      {original.error === "missing" ? <p>It may have been deleted.</p> : <button type="button" className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>}</div>
    : !mine ? <div className="market-message"><h2>This isn’t your build</h2><p>You can make your own version of it instead.</p>
      <Link to={`/builds/new?from=${buildId}`} className="market-secondary character-sign-in">Make your own version</Link></div> : null;

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container build-editor">
      <Link to={mine ? `/builds/${buildId}` : "/builds"} className="market-link">{mine ? "Back to the build" : "All builds"}</Link>
      <h1>{buildId ? "Edit build" : "New build"}</h1>
      {problem || <form onSubmit={save} noValidate>
        <div className="editor-about">
          <label className="market-field editor-title"><span>Title</span>
            <input ref={titleRef} className="market-input" value={draft.title} maxLength={100} aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? "title-error" : undefined} onChange={event => change({ title: event.target.value })} />
            {errors.title && <span role="alert" id="title-error" className="editor-error">{errors.title}</span>}</label>
          <MarketSelect label="Class" value={draft.class} options={CLASSES.map(name => [name, name === "All" ? "Any class" : name])} onChange={value => change({ class: value })} />
          <MarketSelect label="Role" value={draft.role} options={ROLES} onChange={role => change({ role })} />
          <label className="market-field editor-notes"><span>Notes</span>
            <textarea className="market-input" rows={2} maxLength={2000} placeholder="Skills, rotation or anything else" value={draft.description} onChange={event => change({ description: event.target.value })} /></label>
        </div>
        <div className="editor-gear-heading"><h2>Gear</h2>
          {characters.length > 0 && <MarketSelect label="Copy gear from" empty="Choose a character" value="" disabled={!sets} options={characters.map(({ id, name }) => [String(id), name])}
            onChange={value => replaceWith(characters.find(({ id }) => String(id) === value))} />}</div>
        <p role="status" className="market-detail-note">{note}{note === NOT_LOADED && <> <button type="button" className="market-link" onClick={() => { setNote(""); setAttempt(value => value + 1); }}>Try again</button></>}</p>
        {errors.gear && <p role="alert" className="editor-error">{errors.gear}</p>}
        <div className={filling ? "editor-groups is-filling" : "editor-groups"}>{GROUPS.map(([title, kind]) => <section key={kind} className={`editor-group is-${kind}`}>
          <h3>{title}</h3>
          <datalist id={`enchantments-${kind}`}>{ENCHANTMENTS[kind].map(name => <option key={name} value={name} />)}</datalist>
          <ul>{SLOTS.filter(slot => slot.kind === kind).map(slot => <PieceRow key={slot.slot_id} slot={slot} order={SLOTS.indexOf(slot)} piece={draft.pieces[slot.slot_id]} blocked={isBlocked(slot, draft.pieces)}
            set={setOf(draft.pieces[slot.slot_id])} weights={setOf(draft.pieces[slot.slot_id])?.allowed_weights || WEIGHTS} onPick={() => setPicking(slot)} onChange={patch => edit(slot, patch)} onClear={() => clear(slot)} />)}</ul>
        </section>)}</div>
        <div className="editor-save">
          <div><b>{chosen.length} of {places} pieces</b>
            <small>{used.length ? counts.map(({ name, count, note }) => `${count} ${name}${note && ` (${note})`}`).join(", ") : !buildId && "Your draft is kept on this device."}</small>
            {errors.save && <span role="alert" className="editor-error">{errors.save}</span>}</div>
          {buildId ? <Link to={`/builds/${buildId}`} className="market-link">Cancel</Link> : !isEmpty(draft) && <button type="button" className="market-link" onClick={discard}>Discard</button>}
          {user ? <button type="submit" className="editor-submit" disabled={saving}>{saving ? "Saving…" : buildId ? "Save changes" : "Save build"}</button>
            : <Link to="/login" state={{ from: location }} className="editor-submit">Sign in to save</Link>}
        </div>
      </form>}
    </main>
    {picking && <SetPicker slot={picking} sets={sets} failed={setsFailed} onRetry={loadSets} used={used} more={moreSlots(picking, draft.pieces)} onPick={(set, slots) => pick(slots, set)} onClose={() => setPicking(null)} />}
  </div>;
}
