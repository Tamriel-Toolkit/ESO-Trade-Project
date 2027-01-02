import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { fetchSetMarket } from "@/api/api";
import { useTheme } from "@/components/theme-provider";
import Navbar from "@/components/ui/navbar";
import PagePlaceholder from "@/components/PagePlaceholder";
import { useTitle } from "@/hooks/useTitle";
import Missing from "@/components/Missing";
import Gold from "@/components/Gold";
import { QUALITY } from "@/components/MarketOffer";
import { ItemSlot } from "@/components/builds/GearSheet";
import { MarketSelect } from "@/components/MarketSelect";
import { itemUrl, traitAndLevel } from "@/lib/marketplaceFilters";
import { parseBonus } from "@/lib/gear";
import { renderEsoFormattedText } from "@/lib/utils";
import "@/styles/marketplace.css";
import "@/styles/build-page.css";
import "@/styles/item-page.css";

const SERVERS = { NA: "North America", EU: "Europe" };
const SLOT = { 1: "Head", 2: "Necklace", 3: "Chest", 4: "Shoulders", 8: "Waist", 9: "Legs", 10: "Feet", 12: "Ring", 13: "Hands" };
const WEIGHT = { 1: "Light", 2: "Medium", 3: "Heavy" };
const WEAPON = { 1: "Axe", 2: "Mace", 3: "Sword", 4: "Greatsword", 5: "Battle axe", 6: "Maul", 8: "Bow", 9: "Restoration staff", 11: "Dagger", 12: "Inferno staff", 13: "Ice staff", 14: "Shield", 15: "Lightning staff" };
const NAMED = ["Monster", "Mythic"]; // Kinds players know by name.
// Top to bottom, as gear is worn.
const ORDER = [1, 4, 3, 13, 8, 9, 10];

function group(pieces) {
  const armor = Object.entries(WEIGHT).map(([weight, name]) => [`${name} armor`, pieces.filter(piece => SLOT[piece.equip_type] && piece.armor_type === Number(weight) && piece.weapon_type !== 14)
    .sort((a, b) => ORDER.indexOf(a.equip_type) - ORDER.indexOf(b.equip_type))]);
  const jewelry = pieces.filter(piece => [2, 12].includes(piece.equip_type));
  const weapons = pieces.filter(piece => WEAPON[piece.weapon_type]).sort((a, b) => a.weapon_type - b.weapon_type);
  const placed = new Set([...armor.flatMap(([, list]) => list), ...jewelry, ...weapons]);
  return [...armor, ["Jewelry", jewelry], ["Weapons", weapons], ["Other", pieces.filter(piece => !placed.has(piece))]].filter(([, list]) => list.length);
}

/** "(2 items) Adds Health" as a large 2 beside what it gives. */
function Bonus({ text }) {
  const { pieces, perfected, gives } = parseBonus(text) || {};
  if (!pieces) return <li>{renderEsoFormattedText(text)}</li>;
  return <li><b>{pieces}<span className="sr-only">{` ${perfected ? "perfected " : ""}${pieces === 1 ? "item" : "items"}: `}</span></b>
    <p>{perfected && <small aria-hidden="true">Perfected</small>}{renderEsoFormattedText(gives)}</p></li>;
}

function Piece({ piece, offer, server, sold, order }) {
  const label = WEAPON[piece.weapon_type] || SLOT[piece.equip_type] || piece.item_subcategory;
  return <li className={offer ? undefined : "is-unlisted"} style={{ "--order": order }}>
    <ItemSlot item={{ ...piece, quality: offer?.quality || piece.item_rarity }} size="tile" />
    <Link to={offer ? itemUrl(offer, server) : `/items/${piece.game_item_id}?server=${server}`}>{label}<span className="sr-only">, {piece.item_name}{offer && `, ${QUALITY[offer.quality]}`}</span></Link>
    {offer ? <><span className="piece-price"><Gold value={offer.price} /></span><small>{traitAndLevel(offer.trait_name || "No trait", offer.level)}</small><small>{offer.location || "Unknown location"}</small></>
      : sold && <small>Not listed</small>}
  </li>;
}

export default function SetPage() {
  const { setName } = useParams();
  const { serverLocation } = useTheme();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const server = SERVERS[params.get("server")] ? params.get("server") : SERVERS[serverLocation] ? serverLocation : "NA";
  const request = `${server}:${setName}`;

  useEffect(() => {
    let active = true;
    fetchSetMarket(setName, server).then(result => { if (active) setState(result?.success ? { request, ...result } : { request, error: result?.error || "Check your connection and try again." }); });
    return () => { active = false; };
  }, [request, attempt]);

  const change = (key, value) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  const { set, pieces = [], builds, error } = state.request === request ? state : {};
  useTitle(set?.name);
  const traits = [...new Set(pieces.flatMap(piece => piece.offers.map(offer => offer.trait_name)).filter(Boolean))].sort();
  const trait = traits.includes(params.get("trait")) ? params.get("trait") : "";
  const offerFor = piece => piece.offers.find(offer => !trait || offer.trait_name === trait);
  const listed = pieces.filter(offerFor).length;

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container item-page">
      <Link to="/marketplace" className="market-link">All prices</Link>
      {error === "Set not found." ? <Missing key={setName} title="No set with that name" text="Check the spelling, or search for a piece of it." words={setName} />
        : error ? <div role="alert" className="market-message"><h1>Couldn’t open this set</h1><p>{error}</p>
          <button type="button" className="market-secondary" onClick={() => { setState({}); setAttempt(value => value + 1); }}>Try again</button></div>
        : !set ? <PagePlaceholder shape="set">Loading set…</PagePlaceholder> : <>
          <header className="set-heading">
            <div><h1>{set.name}</h1>
              <p>{NAMED.includes(set.category) && `${set.category} set. `}{set.is_tradeable ? "Can be bought." : "Can’t be bought. Comes from:"} {set.source}</p></div>
            <ul aria-label="Set bonuses">{set.bonuses.map((bonus, index) => <Bonus key={index} text={bonus} />)}</ul>
          </header>
          {Boolean(set.is_tradeable && pieces.length) && <div className="set-choices">
            <MarketSelect label="Trait" empty="Any" value={trait} options={traits} onChange={value => change("trait", value)} />
            <MarketSelect label="Server" value={server} options={SERVERS} onChange={value => change("server", value)} />
            <p role="status">{listed} of {pieces.length} pieces for sale{trait && ` with ${trait}`}</p>
          </div>}
          {!pieces.length && <p className="set-empty">No pieces of this set are known yet.</p>}
          <div className="set-pieces">{group(pieces).map(([title, list]) => <section key={title} style={{ "--count": list.length }}>
            <h2>{title}</h2>
            <ul>{list.map((piece, index) => <Piece key={piece.item_name} order={index} piece={piece} offer={offerFor(piece)} server={server} sold={set.is_tradeable} />)}</ul>
          </section>)}</div>
          {builds.length > 0 && <section className="item-builds set-builds" aria-labelledby="builds-title">
            <h2 id="builds-title">Used in these builds</h2>
            <ul>{builds.map(build => <li key={build.id}><Link to={`/builds/${build.id}`}>{build.title}</Link><small>{[build.class === "All" ? "Any class" : build.class, build.role, `${build.pieces} ${build.pieces === 1 ? "piece" : "pieces"}`].join(", ")}</small></li>)}</ul>
          </section>}
        </>}
    </main>
  </div>;
}
