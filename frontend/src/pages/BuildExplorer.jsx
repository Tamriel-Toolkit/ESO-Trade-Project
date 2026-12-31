import { useEffect, useState } from "react";
import { Link, useLocation, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import { fetchBuilds } from "@/api/api";
import { useAuth } from "@/context/AuthContext";
import RecoveryBoundary from "@/components/RecoveryBoundary";
import Navbar from "@/components/ui/navbar";
import { MarketSelect } from "@/components/MarketSelect";
import { Pager } from "@/components/Pager";
import { BuildDetailModal } from "@/components/builds/BuildDetailModal";
import { BuildCreatorModal } from "@/components/builds/BuildCreatorModal";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";

const PAGE_SIZE = 25;
const CLASSES = ["Arcanist", "Dragonknight", "Necromancer", "Nightblade", "Sorcerer", "Templar", "Warden"];
const ROLES = ["Magicka DPS", "Stamina DPS", "Tank", "Healer", "Solo / Arena", "PvP"];
const SOURCES = { players: "Players", examples: "Examples" };
const SORTS = { newest: "Newest", examples: "Examples first", title: "Name, A to Z" };
const LABELS = { search: "Search", class: "Class", role: "Role", from: "From" };

function BuildRow({ build, search }) {
  const open = { pathname: `/builds/${build.id}`, search };
  const compare = new URLSearchParams(search);
  compare.set("tab", "diff");
  const total = build.tradeable_items + build.bop_items;
  return <tr role="row">
    <td role="cell" className="cell-build">
      <Link className="row-open" to={open} state={{ fromBuildList: true }}>{build.title}</Link>
      {build.description && <small className="line-clamp-1">{build.description}</small>}
    </td>
    <td role="cell" className="cell-class">{build.class === "All" ? "Any class" : build.class}</td>
    <td role="cell" className="cell-role">{build.role}</td>
    <td role="cell" className="cell-sets">{build.sets?.join(", ") || "–"}</td>
    <td role="cell" className="cell-buyable">{total ? `${build.tradeable_items} of ${total}` : "–"}</td>
    <td role="cell" className="cell-author">{build.is_curated ? "Example" : build.author || "Unknown"}</td>
    <td role="cell" className="cell-action">
      <Link className="market-link" to={{ pathname: open.pathname, search: compare.toString() }} state={{ fromBuildList: true }} aria-label={`Compare gear with ${build.title}`}>Compare</Link>
    </td>
  </tr>;
}

export function BuildExplorer() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const pick = (key, options) => (options.includes(params.get(key)) ? params.get(key) : "");
  const filters = {
    search: params.get("search") || "", class: pick("class", CLASSES), role: pick("role", ROLES), from: pick("from", Object.keys(SOURCES)),
  };
  const sort = pick("sort", Object.keys(SORTS)) || "newest";
  const rawPage = Number(params.get("page"));
  const page = Number.isSafeInteger(rawPage * PAGE_SIZE) && rawPage > 0 ? rawPage : 1;
  const [draft, setDraft] = useState(filters.search);
  useEffect(() => { setDraft(filters.search); }, [filters.search]);
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);

  // Any change other than the page itself starts again at page 1.
  const update = (patch, options) => setParams(current => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries({ page: "", ...patch })) {
      if (!value || (key === "page" && value === 1) || (key === "sort" && value === "newest")) next.delete(key);
      else next.set(key, String(value));
    }
    return next;
  }, options);

  const query = JSON.stringify({
    class: filters.class || undefined, role: filters.role || undefined, search: filters.search || undefined,
    is_curated: filters.from ? Number(filters.from === "examples") : undefined, sort, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
  });
  useEffect(() => {
    let active = true;
    fetchBuilds(JSON.parse(query)).then(result => {
      if (!active) return;
      if (!result?.success) throw new Error("Build search failed");
      const lastPage = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
      if (page > lastPage) update({ page: lastPage }, { replace: true });
      else setState({ query, builds: result.builds, total: result.total });
    }).catch(() => { if (active) setState({ query, error: true }); });
    return () => { active = false; };
  }, [query, page, attempt]);
  const { builds, total, error } = state.query === query ? state : {};
  const reload = () => { setState({}); setAttempt(value => value + 1); };

  const buildId = useMatch("/builds/:buildId")?.params.buildId;
  const tab = params.get("tab") === "diff" ? "diff" : "gear";
  const list = new URLSearchParams(params);
  list.delete("tab");
  const search = list.toString();
  const close = () => (location.state?.fromBuildList ? navigate(-1) : navigate({ pathname: "/builds", search }, { replace: true }));
  const active = Object.keys(LABELS).filter(key => filters[key]);
  const clear = () => update({ search: "", class: "", role: "", from: "" });

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container market-desk">
      <div className="list-heading">
        <h1>Builds</h1>
        {user ? <button className="market-secondary" onClick={() => setCreating(true)}>Create build</button>
          : <Link to="/login" state={{ from: location }} className="market-secondary">Sign in to create a build</Link>}
      </div>
      <section className="market-controls" aria-label="Search builds">
        <form role="search" className="market-search-form" onSubmit={event => {
          event.preventDefault();
          if (draft.trim() === filters.search) reload();
          else update({ search: draft.trim() });
        }}>
          <label htmlFor="build-query">Name, set or author</label>
          <div className="market-search-line">
            <input id="build-query" type="search" maxLength={160} value={draft} onChange={event => setDraft(event.target.value)} />
            <button type="submit">Search</button></div>
        </form>
        <MarketSelect label="Class" empty="Any" value={filters.class} options={CLASSES} onChange={value => update({ class: value })} />
        <MarketSelect label="Role" empty="Any" value={filters.role} options={ROLES} onChange={role => update({ role })} />
        <MarketSelect label="From" empty="Anyone" value={filters.from} options={SOURCES} onChange={from => update({ from })} />
        <MarketSelect label="Sort" value={sort} options={SORTS} onChange={sort => update({ sort })} />
      </section>
      <div className="market-bar">
        <p className="market-status" role="status">{builds ? `${total.toLocaleString()} ${total === 1 ? "build" : "builds"}` : error ? "" : "Loading builds…"}</p>
        {active.length > 0 && <div className="market-chips" aria-label="Active filters">
          {active.map(key => <button key={key} type="button" aria-label={`Remove ${LABELS[key].toLowerCase()} filter`} onClick={() => update({ [key]: "" })}>
            {LABELS[key]}: {key === "from" ? SOURCES[filters.from] : filters[key]}<X size={12} /></button>)}
          <button type="button" className="market-link" onClick={clear}>Clear filters</button>
        </div>}
      </div>
      {error && <div role="alert" className="market-message"><h2>Couldn’t load builds</h2><p>Check your connection and try again.</p>
        <button className="market-secondary" onClick={reload}>Try again</button></div>}
      {builds && (builds.length ? <>
        <table role="table" className="market-table is-builds" aria-label="Builds">
          <thead role="rowgroup"><tr role="row">{[["build", "Build"], ["class", "Class"], ["role", "Role"], ["sets", "Sets"], ["buyable", "Can buy"], ["author", "By"]].map(([key, title]) =>
            <th key={key} role="columnheader" scope="col" className={`cell-${key}`}>{title}</th>)}
            <th role="columnheader" scope="col" className="cell-action"><span className="sr-only">Compare</span></th></tr></thead>
          <tbody role="rowgroup">{builds.map(build => <BuildRow key={build.id} build={build} search={search} />)}</tbody>
        </table>
        <Pager label="Build pages" page={page} pages={Math.ceil(total / PAGE_SIZE)} onPage={value => update({ page: value })} />
      </> : <div className="market-message"><h2>{active.length ? "No matching builds" : "No builds yet"}</h2>
        {active.length > 0 && <p>Try another name or remove a filter.</p>}</div>)}
    </main>
    {buildId && <RecoveryBoundary onClose={close} resetKey={buildId + tab}><BuildDetailModal key={buildId + tab} buildId={buildId} initialTab={tab} onClose={close} onBuildDeleted={() => { reload(); close(); }} /></RecoveryBoundary>}
    {creating && <RecoveryBoundary onClose={() => setCreating(false)}><BuildCreatorModal onClose={() => setCreating(false)} onBuildCreated={id => {
      reload();
      navigate({ pathname: `/builds/${id}`, search }, { state: { fromBuildList: true } });
    }} /></RecoveryBoundary>}
  </div>;
}

export default BuildExplorer;
