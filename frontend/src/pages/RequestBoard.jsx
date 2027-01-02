import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { RequestCard } from "../components/requests/RequestCard";
import { PlaceholderRows, Results } from "@/components/Results";
import { MarketSelect } from "@/components/MarketSelect";
import { SearchField } from "@/components/SearchField";
import { Pager } from "@/components/Pager";
import { useOrderFilters } from "../hooks/useOrderFilters";
import { useRequestFeed } from "../hooks/useRequestFeed";
import { useReturnPosition } from "../hooks/useReturnPosition";
import { getEsoIconUrl } from "@/lib/utils";
import Gold from "@/components/Gold";
import { STATUS, TYPE, requestSpecs, timeLeft, totalOffer } from "@/lib/requests";
import PagePlaceholder from "@/components/PagePlaceholder";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { useTint } from "@/components/Backdrop";
import { QUALITY } from "@/components/MarketOffer";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";

const PAGE_SIZE = 25;
const CATEGORIES = ["Weapons", "Apparel", "Jewelry", "Consumables", "Materials", "Glyphs", "Furnishings", "Miscellaneous"];
const SERVERS = { NA: "North America", EU: "Europe" };
const STATUSES = { OPEN: "Open", ACTIVE: "Open, claimed or sent", IN_PROGRESS: "Claimed", COMPLETED: "Sent", FULFILLED: "Done", ALL: "All" };
export const REQUEST_SORTS = { newest: "Newest", gold_desc: "Highest price each", gold_asc: "Lowest price each", expiring_soon: "Expiring soon" };
const SORTS = { ...REQUEST_SORTS, quality_desc: "Highest quality" };

function RequestRow({ request, location, onOpen }) {
  const id = `request-${request.id}`;
  return <tr role="row" className={request.quantity > 1 ? undefined : "is-single"}>
    <td role="cell" className="cell-item">
      <span className="market-art" aria-hidden="true">{request.icon_url && <img src={getEsoIconUrl(request.icon_url)} alt="" loading="lazy" onError={event => { event.target.style.display = "none"; }} />}</span>
      <Link id={id} className={`row-open quality-${request.quality || 1}`} to={`/requests/${request.id}`} onClick={() => onOpen(id)}
        state={{ from: { pathname: location.pathname, search: location.search } }}>{request.item_name}</Link>
      <small>{requestSpecs(request).join(", ")}</small>
    </td>
    <td role="cell" className="cell-type">{TYPE[request.request_type]}</td>
    <td role="cell" className="cell-quantity">{(request.quantity || 1).toLocaleString()}</td>
    <td role="cell" className="cell-unit"><Gold value={request.offered_gold_price || 0} /></td>
    <td role="cell" className="cell-total" data-quantity={request.quantity > 1 ? request.quantity.toLocaleString() : undefined}><Gold value={totalOffer(request)} /></td>
    <td role="cell" className="cell-status">{STATUS[request.status] || request.status}</td>
    <td role="cell" className="cell-seen">{request.status === "OPEN" ? timeLeft(request.expires_at) : "–"}</td>
  </tr>;
}

export function RequestBoard() {
  useTitle("Requests");
  const { user } = useAuth();
  const location = useLocation();
  const [filters, update] = useOrderFilters({
    server: Object.keys(SERVERS), type: ["ALL", "CRAFTING", "WTB"], category: ["", ...CATEGORIES],
    status: Object.keys(STATUSES), sort: Object.keys(SORTS),
  });
  const { server, type, category, status, sort, page, search } = filters;
  const [more, setMore] = useState(false);
  const { requests, totalCount, ready, loading, error, refresh } = useRequestFeed({
    server, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
    status: status === "ACTIVE" ? "OPEN,IN_PROGRESS,COMPLETED" : status,
    request_type: type === "ALL" ? undefined : type, category: category || undefined, search: search.trim() || undefined, sort,
  }, user?.id);
  const pages = Math.max(1, Math.ceil((totalCount || 0) / PAGE_SIZE));
  useEffect(() => {
    if (!loading && totalCount !== undefined && page > pages) update({ page: pages });
  }, [loading, page, totalCount, pages]);
  const remember = useReturnPosition(!loading && !error);

  const chips = [
    search && ["search", `Search: ${search}`, ""], type !== "ALL" && ["type", `Type: ${TYPE[type]}`, "ALL"],
    category && ["category", `Category: ${category}`, ""], status !== "OPEN" && ["status", `Status: ${STATUSES[status]}`, "OPEN"],
  ].filter(Boolean);

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container market-desk">
      <div className="list-heading">
        <h1>Requests</h1>
        <Link to="/my-orders" className="market-link">My orders</Link>
        <Link to={`/requests/new?server=${server}`} className="market-secondary">New request</Link>
      </div>
      <section className="market-controls" role="search" aria-label="Filter requests">
        <SearchField label="Item or set" value={search} onSearch={search => update({ search })} />
        <MarketSelect label="Server" value={server} options={SERVERS} onChange={server => update({ server })} />
        <MarketSelect label="Type" value={type} options={{ ALL: "Any", ...TYPE }} onChange={type => update({ type })} />
        <MarketSelect label="Category" empty="Any" value={category} options={CATEGORIES} onChange={category => update({ category })} />
        <button type="button" className="market-secondary" aria-expanded={more} aria-controls="request-more" onClick={() => setMore(!more)}>
          More filters{status !== "OPEN" && " (1)"}</button>
      </section>
      {more && <div className="market-advanced" id="request-more">
        <MarketSelect label="Status" value={status} options={STATUSES} onChange={status => update({ status })} />
        <MarketSelect label="Sort" value={sort} options={SORTS} onChange={sort => update({ sort })} />
      </div>}
      <div className="market-bar">
        <p className="market-status" role="status">{loading ? "Loading requests…" : error ? "" : `${totalCount.toLocaleString()} ${totalCount === 1 ? "request" : "requests"}`}</p>
        {chips.length > 0 && <div className="market-chips" aria-label="Active filters">
          {chips.map(([key, label, empty]) => <button key={key} type="button" onClick={() => update({ [key]: empty })}>{label}<X size={12} aria-hidden="true" /><span className="sr-only">, remove filter</span></button>)}
          <button type="button" className="market-link" onClick={() => update({ search: "", type: "ALL", category: "", status: "OPEN" })}>Clear filters</button>
        </div>}
      </div>
      {error && <div role="alert" className="market-message"><h2>Couldn’t load requests</h2><p>{error}</p>
        <button className="market-secondary" onClick={refresh}>Try again</button></div>}
      {loading && !requests.length && <PlaceholderRows />}
      {ready && (requests.length ? <>
        <Results loading={loading}><table role="table" className="market-table is-requests" aria-label="Requests">
          <thead role="rowgroup"><tr role="row">{[["item", "Item"], ["type", "Type"], ["quantity", "Quantity"], ["unit", "Price each"], ["total", "Total offer"], ["status", "Status"], ["seen", "Expires"]].map(([key, title]) =>
            <th key={key} role="columnheader" scope="col" className={`cell-${key}`}>{title}</th>)}</tr></thead>
          <tbody role="rowgroup">{requests.map(request => <RequestRow key={request.id} request={request} location={location} onOpen={remember} />)}</tbody>
        </table></Results>
        <Pager label="Request pages" page={page} pages={pages} onPage={page => update({ page })} />
      </> : !loading && <div className="market-message">
        <h2>{chips.length ? "No matching requests" : `No open requests in ${SERVERS[server]}`}</h2>
        {chips.length > 0 && <p>Try another name or remove a filter.</p>}</div>)}
    </main>
  </div>;
}

export function RequestDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const from = location.state?.from;
  const back = ["/my-orders", "/requests/my-orders", "/requests"].includes(from?.pathname) ? from : "/requests";
  const { requests, ready, loading, error, notice, refresh, busyId, actions } = useRequestFeed({}, user?.id, { detailId: id });
  useTitle(requests?.[0]?.item_name ? `Request for ${requests[0].item_name}` : "Request");
  const gone = error === "Request not found.";
  const quality = requests?.[0]?.quality;
  useTint(quality > 1 && QUALITY[quality] && `quality-${QUALITY[quality].toLowerCase()}`);
  return <div className="exchange-page"><Navbar /><main className="exchange-container market-desk">
    <Link to={back} className="market-link">{String(back.pathname || back).includes("orders") ? "Back to my orders" : "Back to requests"}</Link>
    {!error && !ready && <h1 className="sr-only">Request details</h1>}
    {notice && <p role="alert">{notice}</p>}
    {error ?
      <div role="alert" className="market-message"><h1>{gone ? "No such request" : "Couldn’t open this request"}</h1><p>{gone ? "It may have been removed." : error}</p>
        {gone ? <Link to="/requests" className="market-secondary character-sign-in">See all requests</Link> : <button type="button" onClick={refresh} className="market-secondary">Try again</button>}</div> :
      !ready ? <PagePlaceholder shape="request">Loading request…</PagePlaceholder> : <Results loading={loading}>
        <RequestCard page request={requests[0]} currentUser={user} {...actions} loginFrom={location}
          isClaiming={busyId !== null} isCanceling={busyId !== null} /></Results>}
  </main></div>;
}

export default RequestBoard;
