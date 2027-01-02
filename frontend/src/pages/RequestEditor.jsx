import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch, createTradeRequest, fetchCraftableSets, fetchSets } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import SignInFirst from "@/components/SignInFirst";
import { useTheme } from "@/components/theme-provider";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { useUnsaved } from "@/hooks/useUnsaved";
import Gold from "@/components/Gold";
import { MarketSelect } from "@/components/MarketSelect";
import MarketNow from "@/components/requests/MarketNow";
import { ItemSlot } from "@/components/builds/GearSheet";
import { TRAITS } from "@/lib/buildDraft";
import { LEVELS, STYLES, groupItems, itemId, requestPayload, startingChoices } from "@/lib/requestForm";
import { QUALITY, TYPE, requestSpecs } from "@/lib/requests";
import "@/styles/marketplace.css";
import "@/styles/build-page.css";
import "@/styles/build-editor.css";

const SERVERS = { NA: "North America", EU: "Europe" };
const whole = value => /^\d+$/.test(value) && Number(value) > 0;

/** `wanted` is a name from a link. It is picked by itself when exactly one item has that name. */
function ItemSearch({ inputRef, error, wanted, onPick, onWanted }) {
  const [query, setQuery] = useState(wanted);
  const [found, setFound] = useState(null);
  const words = query.trim();
  useEffect(() => {
    setFound(null);
    if (words.length < 2) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await apiFetch(`/api/items?search=${encodeURIComponent(words)}&limit=100`);
        if (!response.ok) throw new Error();
        const { items } = await response.json();
        if (!active) return;
        const groups = groupItems(items || []);
        const same = groups.filter(({ name }) => name.toLowerCase() === wanted.toLowerCase());
        if (words === wanted && same.length === 1) onWanted(same[0]);
        else setFound({ items: groups.slice(0, 12) });
      } catch { if (active) setFound({ failed: true }); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [words]);
  // Enter and the down arrow go to the first match, rather than posting a request without an item.
  const list = useRef(null);
  function keys(event) {
    if (event.key !== "Enter" && event.key !== "ArrowDown") return;
    event.preventDefault();
    list.current?.querySelector("button")?.focus();
  }
  return <div className="request-search">
    <label className="market-field"><span>Item</span>
      <input ref={inputRef} type="search" className="market-input" value={query} maxLength={100} autoComplete="off" aria-invalid={Boolean(error)} aria-describedby={error ? "item-error" : undefined} onChange={event => setQuery(event.target.value)} onKeyDown={keys} /></label>
    {error && <span role="alert" id="item-error" className="editor-error">{error}</span>}
    <p role="status" className="market-detail-note">{words.length < 2 ? "" : !found ? "Searching…" : found.failed ? "Couldn’t search. Try again." : found.items.length ? "" : "No item matches. Try fewer words."}</p>
    {found?.items?.length > 0 && <ul aria-label="Matching items" ref={list}>{found.items.map(item => <li key={item.game_item_id}><button type="button" onClick={() => onPick(item)}>
      <ItemSlot item={{ item_icon: item.icon_url, quality: item.rarity }} size="small" />
      <span><b className={`quality-${item.rarity || 1}`}>{item.name}</b><small>{[item.subcategory || item.category, item.set].filter(Boolean).join(", ")}</small></span></button></li>)}</ul>}
  </div>;
}

export default function RequestEditor() {
  useTitle("New request");
  const { user } = useAuth();
  const { serverLocation } = useTheme();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [server, setServer] = useState(SERVERS[params.get("server")] ? params.get("server") : serverLocation || "NA");
  const [item, setItem] = useState(null);
  const [choices, setChoices] = useState({});
  const [offer, setOffer] = useState("");
  const [handle, setHandle] = useState("");
  const [note, setNote] = useState("");
  const [sets, setSets] = useState([]);
  const [bound, setBound] = useState("");
  const [wanted, setWanted] = useState(() => (params.get("item") || "").trim().slice(0, 100));
  const [errors, setErrors] = useState({});
  const [posting, setPosting] = useState(false);
  const fields = { item: useRef(null), quantity: useRef(null), offer: useRef(null), handle: useRef(null) };

  useEffect(() => { if (user) setHandle(user.eso_handle || user.username || ""); }, [user?.id]);
  useUnsaved("request", user?.id, item || offer || note ? { server, item, choices, offer, handle, note } : null, kept => {
    setServer(kept.server);
    setItem(kept.item);
    setChoices(kept.choices);
    setOffer(kept.offer);
    setHandle(kept.handle);
    setNote(kept.note);
  });
  useEffect(() => { fetchCraftableSets().then(result => { if (Array.isArray(result)) setSets(result); }); }, []);

  // Sets that bind to whoever finds them. Only a warning, because a few of their pieces can still be traded.
  useEffect(() => {
    let active = true;
    setBound("");
    if (item?.set) fetchSets({ search: item.set, is_tradeable: 0 }).then(result => { if (active && result?.sets?.some(({ name }) => name.toLowerCase() === item.set.toLowerCase())) setBound(item.set); });
    return () => { active = false; };
  }, [item?.set]);

  const choose = patch => { setChoices(current => ({ ...current, ...patch })); setErrors({}); };
  function pick(next) {
    setItem(next);
    setChoices(startingChoices(next));
    setErrors({});
    setTimeout(() => fields.offer.current?.focus());
  }
  /** Fills in what the link asked for, as far as this item has it. */
  function pickWanted(next) {
    const choices = startingChoices(next);
    const trait = params.get("trait"), quality = Number(params.get("quality"));
    setItem(next);
    setChoices({ ...choices, ...(TRAITS[next.kind]?.includes(trait) && { trait }), ...(QUALITY[quality] && { quality }) });
  }
  function change() {
    setItem(null);
    setWanted("");
    setTimeout(() => fields.item.current?.focus());
  }
  async function post(event) {
    event.preventDefault();
    const problems = {};
    if (!item) problems.item = "Choose an item.";
    else if (!item.kind && !(whole(choices.quantity) && Number(choices.quantity) <= 5000)) problems.quantity = "Enter a number from 1 to 5,000.";
    if (!whole(offer)) problems.offer = "Enter an offer in whole gold, above 0.";
    if (!handle.trim()) problems.handle = "Enter your ESO account name so the item can be mailed to you.";
    const first = Object.keys(problems)[0];
    if (first) { setErrors(problems); fields[first].current?.focus(); return; }
    setPosting(true);
    const result = await createTradeRequest(requestPayload({ item, choices, server, offer, handle, note }));
    setPosting(false);
    if (!result?.success) { setErrors({ post: result?.error || "Couldn’t post the request. Try again." }); return; }
    navigate(result.request_id ? `/requests/${result.request_id}` : `/requests?server=${server}`, { replace: true });
  }

  const gear = Boolean(item?.kind);
  const amount = gear ? 1 : whole(choices.quantity || "") ? Number(choices.quantity) : 0;
  const draft = item && requestPayload({ item, choices, server, offer, handle, note });
  const text = (name, label, props, set) => <label className="market-field"><span>{label}</span>
    <input ref={fields[name]} className="market-input" aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : undefined} onChange={event => { set(event.target.value); setErrors({}); }} {...props} />
    {errors[name] && <span role="alert" id={`${name}-error`} className="editor-error">{errors[name]}</span>}</label>;

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container build-editor">
      <Link to="/requests" className="market-link">All requests</Link>
      <h1>New request</h1>
      {!user ? <SignInFirst title="Sign in to post a request" waiting={<p role="status">Loading…</p>}>Sellers need your ESO account name to mail the item.</SignInFirst>
        : <form onSubmit={post} noValidate className="request-columns">
          <div>
            {item ? <div className="order-item"><ItemSlot item={{ item_icon: item.icon_url, quality: choices.quality }} size="tile-small" />
              <div><b className={`quality-${choices.quality}`}>{item.name}</b><small>{[item.subcategory || item.category, item.set].filter(Boolean).join(", ")}</small></div>
              <button type="button" className="market-link" onClick={change}>Change item</button></div>
              : <ItemSearch inputRef={fields.item} error={errors.item} wanted={wanted} onPick={pick} onWanted={pickWanted} />}
            {bound && <p role="status" className="market-detail-note">Most pieces of {bound} can’t be traded, so sellers may not be able to send you this one.</p>}
            {item && <div className="request-choices">
              {gear && <MarketSelect label="Trait" value={choices.trait} options={["None", ...TRAITS[item.kind]]} onChange={trait => choose({ trait })} />}
              <MarketSelect label="Quality" value={String(choices.quality)} options={QUALITY} onChange={quality => choose({ quality: Number(quality) })} />
              {gear ? <>
                <MarketSelect label="Level" value={choices.level} options={LEVELS} onChange={level => choose({ level })} />
                {item.kind !== "jewelry" && <MarketSelect label="Style" value={choices.style} options={STYLES} onChange={style => choose({ style })} />}
                {!item.set && <MarketSelect label="Crafted set" empty="No set" value={choices.set} options={sets.map(({ name }) => name)} onChange={set => choose({ set })} />}
              </> : text("quantity", "Quantity", { value: choices.quantity, inputMode: "numeric", maxLength: 4 }, quantity => choose({ quantity }))}
            </div>}
            <div className="order-offer">
              {text("offer", "Gold offer per item", { value: offer, inputMode: "numeric", maxLength: 10 }, setOffer)}
              <MarketSelect label="Server" value={server} options={SERVERS} onChange={setServer} />
              {item && <MarketNow id={itemId(item, choices)} quality={choices.quality} server={server} newTab />}
            </div>
            <div className="order-offer">
              {text("handle", "ESO account name", { value: handle, maxLength: 60, placeholder: "@name" }, setHandle)}
              {text("note", "Note (optional)", { value: note, maxLength: 500 }, setNote)}
            </div>
          </div>
          <aside className="request-order" aria-label="Your request">
            <h2>Your request</h2>
            {item ? <><div className="order-item"><ItemSlot item={{ item_icon: item.icon_url, quality: choices.quality }} />
              <div><small>{TYPE[draft.request_type]}</small><b className={`quality-${choices.quality}`}>{amount > 1 && `${amount.toLocaleString()} × `}{item.name}</b></div></div>
              <ul>{requestSpecs(draft).map(line => <li key={line}>{line}</li>)}</ul></> : <p className="market-detail-note">Choose an item to start.</p>}
            <p className="request-total"><span>Total offer</span><Gold value={whole(offer) ? Number(offer) * (amount || 1) : 0} /></p>
            <small>Open for 7 days. You pay when the item arrives by mail.</small>
            {errors.post && <span role="alert" className="editor-error">{errors.post}</span>}
            <button type="submit" className="editor-submit" disabled={posting}>{posting ? "Posting…" : "Post request"}</button>
          </aside>
        </form>}
    </main>
  </div>;
}
