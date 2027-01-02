import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { fetchBuildById, fetchBuildDeals, fetchBuildGearDiff, fetchCharacters, deleteBuild } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/components/theme-provider";
import Navbar from "@/components/ui/navbar";
import PagePlaceholder from "@/components/PagePlaceholder";
import { useTitle } from "@/hooks/useTitle";
import { useTint } from "@/components/Backdrop";
import { slotLabel } from "@/lib/buildDraft";
import { classColor } from "@/lib/characters";
import ClassEmblem, { ClassCrest } from "@/components/ClassEmblem";
import { MarketSelect } from "@/components/MarketSelect";
import { ReportButton } from "@/components/ReportButton";
import { GearSheet } from "@/components/builds/GearSheet";
import { SetBonuses } from "@/components/builds/SetBonuses";
import { glyphsFor, materialsFor, pieceOffers } from "@/lib/shopping";
import { UpgradeList } from "@/components/builds/UpgradeList";
import { ShoppingList } from "@/components/builds/ShoppingList";
import { PieceCount } from "@/components/builds/PieceCount";
import { lastShopping, saveLastShopping } from "@/lib/shoppingMemory";
import "@/styles/marketplace.css";
import "@/styles/build-page.css";

const SERVERS = { NA: "North America", EU: "Europe" };

const named = slots => slots.map(slot => ({ ...slot, slot_name: slotLabel(slot.slot_name) }));

function useShopping(buildId, characterId, server, ready) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const key = `${buildId}:${characterId}:${server}`;
  useEffect(() => {
    if (!ready) return;
    let active = true;
    Promise.all([characterId ? fetchBuildGearDiff(buildId, characterId, server) : { success: true, slot_diffs: null },
      fetchBuildDeals(buildId, { server, characterId: characterId || undefined })]).then(([diff, deals]) => {
      if (active) setState(diff?.success && deals?.success ? { key, diffs: diff.slot_diffs && named(diff.slot_diffs), glyphs: diff.glyphs || [], materials: diff.materials || [], materialsToAdd: deals.materials || [], slots: named(deals.deals_by_slot), glyphsToAdd: deals.glyphs || [] } : { key, error: true });
    }).catch(() => { if (active) setState({ key, error: true }); });
    return () => { active = false; };
  }, [buildId, characterId, server, ready, key, attempt]);
  return { ...(state.key === key ? state : {}), retry: () => { setState({}); setAttempt(value => value + 1); } };
}

export default function BuildPage() {
  const { buildId } = useParams();
  const { user, loading: signingIn, unsure, refreshUser } = useAuth();
  const { serverLocation } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [build, setBuild] = useState(null);
  const [error, setError] = useState("");
  const [noCharacters, setNoCharacters] = useState(false);
  const [characterTry, setCharacterTry] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [characters, setCharacters] = useState(null);
  const [deleting, setDeleting] = useState("");
  const [bought, setBought] = useState(new Set());
  const [skipped, setSkipped] = useState(new Set());
  const [gone, setGone] = useState(null);
  const [picks, setPicks] = useState(new Map()); // The listing planned for each slot.
  const [marked, setMarked] = useState(null);
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    let active = true;
    setBuild(null);
    setError("");
    fetchBuildById(buildId).then(result => {
      if (!active) return;
      if (result?.success) setBuild(result.build);
      else setError(result?.error || "Check your connection and try again.");
    });
    return () => { active = false; };
  }, [buildId, attempt]);
  useEffect(() => {
    let active = true;
    setCharacters(null);
    if (signingIn) return;
    if (!user) { setCharacters([]); return; }
    setNoCharacters(false);
    fetchCharacters().catch(() => null).then(result => { if (active) { setCharacters(result?.characters || []); setNoCharacters(!result?.success); } });
    return () => { active = false; };
  }, [user?.id, signingIn, characterTry]);

  const server = SERVERS[params.get("server")] ? params.get("server") : SERVERS[serverLocation] ? serverLocation : "NA";
  // "none" shops for the whole build. Without a choice, a character of the build's class comes first,
  // then the one used last time.
  const asked = params.get("character");
  const last = characters?.find(({ id }) => id === lastShopping(user?.id)?.character?.id);
  const fits = ({ class: name }) => name === build?.class;
  const preferred = (last && fits(last) ? last : characters?.find(fits)) || last || characters?.[0];
  const character = asked === "none" ? null : characters?.find(({ id }) => String(id) === asked) || preferred;
  const change = patch => setParams(current => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(patch)) next.set(key, value);
    return next;
  }, { replace: true, state: location.state });

  useEffect(() => {
    if (user && build && character) saveLastShopping(user.id, { build: { id: build.id, title: build.title }, character: { id: character.id, name: character.name } });
  }, [user?.id, build, character?.id]);

  const shopping = useShopping(buildId, character?.id, server, Boolean(build && characters));
  const comparisons = useMemo(() => shopping.diffs && new Map(shopping.diffs.map(diff => [diff.slot_id, { ...diff, glyph: shopping.glyphs.find(({ slots }) => slots.includes(diff.slot_id)), lowerQuality: shopping.materials.some(({ slots }) => slots.includes(diff.slot_id)) }])), [shopping.diffs]);
  const offers = useMemo(() => shopping.slots && pieceOffers(shopping.slots, gone), [shopping.slots, gone]);
  // Pieces on the character, in any trait, and those ticked off. Without a character nothing counts until something is bought.
  const has = useMemo(() => (shopping.diffs || bought.size ? new Set([...(shopping.diffs || []).filter(diff => diff.status !== "missing").map(diff => diff.slot_id), ...bought]) : null), [shopping.diffs, bought]);
  const worn = shopping.diffs?.filter(diff => diff.status === "matched").length;
  useTint(classColor(build?.class));
  useTitle(build?.title);
  const back = { pathname: "/builds", search: location.state?.fromBuilds || "" };
  const canDelete = build && user && !build.is_curated && (build.user_id === user.id || user.role === "admin");

  async function remove() {
    if (!window.confirm(`Delete "${build.title}"? This can’t be undone.`)) return;
    setDeleting("busy");
    const result = await deleteBuild(buildId);
    if (result?.success) navigate(back);
    else setDeleting(result?.error || "Couldn’t delete the build.");
  }

  // What goes on the pieces, next to the gear it is for.
  const slotNames = new Map([...(shopping.slots || []), ...(shopping.diffs || [])].map(slot => [slot.slot_id, slot.slot_name]));
  const slotName = id => slotNames.get(id);
  const materials = shopping.slots ? materialsFor(shopping.materials, shopping.materialsToAdd, picks) : [];
  const upgrades = !shopping.slots ? [] : [
    { title: "Glyphs to add", rows: glyphsFor(shopping.glyphsToAdd, skipped), note: "A listing doesn’t say how a piece is enchanted, so check it before you buy a glyph." },
    { title: "Materials to raise quality", rows: materials, each: true },
    { title: "Enchantments to change", rows: shopping.glyphs },
  ].filter(({ rows }) => rows.length);

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container build-page">
      <Link to={back} className="market-link">All builds</Link>
      {error ? <div role="alert" className="market-message"><h1>{error === "Build not found." ? "No such build" : "Couldn’t open this build"}</h1><p>{error === "Build not found." ? "It may have been deleted." : error}</p>
        {error === "Build not found." ? <Link to="/builds" className="market-secondary character-sign-in">See all builds</Link> : <button type="button" className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>}</div>
        : !build ? <PagePlaceholder shape="gear">Loading build…</PagePlaceholder> : <>
          <header className="build-heading">
              <ClassCrest name={build.class} />
            <h1><ClassEmblem name={build.class} />{build.title}</h1>
            <p>{[build.class === "All" ? "Any class" : build.class, build.role, build.is_curated ? "Example build" : build.author && `By ${build.author}`].filter(Boolean).join(", ")}
              {build.source_url && <> <a href={build.source_url} target="_blank" rel="noopener noreferrer">Read the guide</a></>}</p>
            {build.description && <p className="build-notes">{build.description}</p>}
          </header>
          <div className="build-columns">
            <section className="shopping" aria-labelledby="shopping-title">
              <h2 id="shopping-title">Shopping list</h2>
              <div className="shopping-for">
                {characters?.length > 0 && <MarketSelect label="For" value={character ? String(character.id) : "none"}
                  options={[...characters.map(({ id, name }) => [String(id), name]), ["none", "The whole build"]]} onChange={value => change({ character: value })} />}
                <MarketSelect label="Server" value={server} options={SERVERS} onChange={value => change({ server: value })} />
              </div>
              {characters && !characters.length && <p className="shopping-note">{unsure || (user && noCharacters) ? <>Couldn’t load your characters. This is the whole build. <button type="button" className="market-link" onClick={() => user ? setCharacterTry(characterTry + 1) : refreshUser()}>Try again</button></>
                : user ? <><Link to="/characters">Add your characters</Link> to leave out what they already wear.</>
                : <><Link to="/login" state={{ from: location }}>Sign in</Link> to leave out what your character already wears.</>}</p>}
              {shopping.error ? <div role="alert" className="market-message"><p>Couldn’t load the shopping list.</p>
                <button type="button" className="market-secondary" onClick={shopping.retry}>Try again</button></div>
                : !shopping.slots ? <p role="status" className="shopping-note is-waiting">Looking for the best offers…</p> : <>
                  {shopping.diffs && <div className="worn-count"><p>{character.name} wears {worn} of {shopping.diffs.length} pieces</p>
                    <PieceCount pieces={shopping.diffs} /></div>}
                  {character?.level > 0 && character.level < 50 && <p className="shopping-note">Only gear {character.name} can wear at level {character.level} is listed.</p>}
                  <ShoppingList key={`${user?.id}:${character?.id}:${server}`} title={build.title} buildId={build.id} characterId={character?.id} userId={user?.id} extras={[["Enchantments", shopping.glyphs], ["Materials", materials]]}
                    slots={shopping.slots} glyphs={shopping.glyphsToAdd} items={build.items} wornIn={comparisons} onBought={setBought} onSkipped={setSkipped} onGone={setGone} onPicks={setPicks} onPoint={setPicked} server={server} onServer={value => change({ server: value })} />
                </>}
            </section>
            {upgrades.length > 0 && <section className="build-upgrades" aria-labelledby="upgrades-title">
              <h2 id="upgrades-title">Glyphs and materials</h2>
              <div>{upgrades.map(upgrade => <UpgradeList key={upgrade.title} {...upgrade} nameOf={slotName} server={server} />)}</div>
            </section>}
            <section aria-labelledby="gear-title">
              <h2 id="gear-title">Gear</h2>
              <SetBonuses items={build.items} sets={build.sets} has={has} onMark={setMarked} />
              <GearSheet slots={build.items.map(item => ({ slot: item.slot_id, name: slotLabel(item.slot_name), item }))} comparisons={comparisons} offers={offers} bought={shopping.slots && bought} server={server} marked={marked} picked={picked} />
            </section>
          </div>
          <footer className="build-footer">
            {build.user_id && build.user_id === user?.id && !build.is_curated && <Link to={`/builds/${build.id}/edit`} className="market-link">Edit build</Link>}
            <Link to={`/builds/new?from=${build.id}`} className="market-link">Make your own version</Link>
            {!build.is_curated && build.user_id !== user?.id && <ReportButton kind="build" id={build.id} signedIn={Boolean(user)} />}
            {canDelete && <button type="button" className="market-link" disabled={deleting === "busy"} onClick={remove}>{deleting === "busy" ? "Deleting…" : "Delete build"}</button>}
            {deleting && deleting !== "busy" && <p role="alert">{deleting}</p>}
          </footer>
        </>}
    </main>
  </div>;
}
