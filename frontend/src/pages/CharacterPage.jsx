import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { fetchCharacterProfile, fetchClosestBuilds } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import SignInFirst from "@/components/SignInFirst";
import { seenLabel } from "@/components/MarketOffer";
import Navbar from "@/components/ui/navbar";
import PagePlaceholder from "@/components/PagePlaceholder";
import { useTitle } from "@/hooks/useTitle";
import { useTint } from "@/components/Backdrop";
import ClassEmblem, { ClassCrest } from "@/components/ClassEmblem";
import { GearSheet } from "@/components/builds/GearSheet";
import { BuildCost, useBuildCosts } from "@/components/builds/BuildCost";
import { PieceCount } from "@/components/builds/PieceCount";
import { countSets, marks } from "@/lib/gear";
import { setUrl } from "@/lib/marketplaceFilters";
import { characterFacts, classColor, utcDate } from "@/lib/characters";
import "@/styles/marketplace.css";
import "@/styles/build-page.css";

/** The builds this character is closest to finishing, each opening its shopping list. */
function ClosestBuilds({ character }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    setResult(null);
    fetchClosestBuilds(character.id).then(value => { if (active) setResult(value); });
    return () => { active = false; };
  }, [character.id]);
  // Started builds first, then any that still need something. Finished ones only when nothing else is left.
  const unfinished = result?.builds?.filter(build => build.worn < build.total) || [];
  const started = unfinished.filter(build => build.worn);
  const shown = started.length ? started : unfinished.length ? unfinished : result?.builds;
  const costs = useBuildCosts(shown, character.id);
  const all = `/builds${character.class ? `?${new URLSearchParams({ class: character.class })}` : ""}`;
  return <section className="shopping" aria-labelledby="closest-title">
    <h2 id="closest-title">Shop for a build</h2>
    {!result ? <p role="status" className="shopping-note">Comparing builds…</p>
      : !result.success ? <p role="alert" className="shopping-note">Couldn’t compare builds. You can still <Link to={all}>choose one</Link>.</p>
        : !result.builds.length ? <p className="shopping-note">No builds for this class yet. <Link to="/builds">See all builds</Link></p> : <>
          <p className="shopping-note">{started.length ? `The builds ${character.name} is closest to finishing.` : "Choose a build to see what it needs and what it costs."}</p>
          <ul className="closest-builds">{shown.map(build => <li key={build.id}>
            <Link to={`/builds/${build.id}?character=${character.id}`}>{build.title}</Link>
            <small>{build.role}, wears {build.worn} of {build.total}, {build.worn === build.total ? "complete" : !build.can_buy ? "nothing to buy"
              : costs[build.id] ? <BuildCost cost={costs[build.id]} left /> : `${build.can_buy} to buy`}</small>
            <PieceCount worn={build.worn} total={build.total} />
          </li>)}</ul>
          {result.total > shown.length && <Link to={all} className="market-link">All {result.total} builds</Link>}
        </>}
  </section>;
}

export default function CharacterPage() {
  const { characterId } = useParams();
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [marked, setMarked] = useState(null);
  useEffect(() => {
    let active = true;
    setProfile(null);
    setError("");
    if (!user) return;
    fetchCharacterProfile(characterId).then(result => {
      if (!active) return;
      if (result?.success) setProfile(result);
      else setError(result?.error || "Check your connection and try again.");
    });
    return () => { active = false; };
  }, [characterId, user?.id, attempt]);

  const character = profile?.character;
  const slots = profile?.slots || [];
  const hasGear = slots.some(slot => slot.item);
  const sets = countSets(slots);
  const synced = utcDate(character?.last_sync_at);
  useTint(classColor(character?.class));
  useTitle(character?.name);

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container build-page">
      <Link to="/characters" className="market-link">All characters</Link>
      {!user ? <SignInFirst heading="h1" title="Sign in to see this character" />
        : error ? <div role="alert" className="market-message"><h1>{error === "Character not found." ? "No such character" : "Couldn’t open this character"}</h1><p>{error === "Character not found." ? "It may have been removed, or belong to another account." : error}</p>
          {error === "Character not found." ? <Link to="/characters" className="market-secondary character-sign-in">See your characters</Link> : <button type="button" className="market-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>}</div>
          : !profile ? <PagePlaceholder shape="gear">Loading gear…</PagePlaceholder> : <>
            <header className="build-heading">
              <ClassCrest name={character.class} />
              <h1><ClassEmblem name={character.class} />{character.name}</h1>
              <p>{characterFacts(character).join(", ")}</p>
              <p>{synced && hasGear && <span title={synced.toLocaleString()}>Gear updated {seenLabel(synced).toLowerCase()}. </span>}<Link to={`/traits?character=${character.id}`}>Trait research</Link>{hasGear && <> <Link to={`/builds/new?character=${character.id}`}>Make a build from this gear</Link></>}</p>
            </header>
            <div className="build-columns">
              <div className="build-side">
                <ClosestBuilds character={character} />
                {sets.length > 0 && <table className="character-sets">
                  <caption>Set pieces</caption>
                  <thead><tr><th scope="col">Set</th><th scope="col">Front bar</th><th scope="col">Back bar</th></tr></thead>
                  <tbody>{sets.map(set => <tr key={set.name}><th scope="row"><Link to={setUrl(set.name)} {...marks(set.name, setMarked)}>{set.name}</Link></th><td>{set.front}</td><td>{set.back}</td></tr>)}</tbody>
                </table>}
              </div>
              <section aria-labelledby="gear-title">
                <h2 id="gear-title">Gear</h2>
                {hasGear ? <GearSheet slots={slots} marked={marked} />
                  : <p className="shopping-note">No gear yet. Log in to this character in the game with the ESOTrade addon on.</p>}
              </section>
            </div>
          </>}
    </main>
  </div>;
}
