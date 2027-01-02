import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useOrderFilters } from "../hooks/useOrderFilters";
import { useRequestFeed } from "../hooks/useRequestFeed";
import { useAuth } from "../context/AuthContext";
import SignInFirst from "@/components/SignInFirst";
import { RequestCard } from "../components/requests/RequestCard";
import { PlaceholderRows, Results } from "@/components/Results";
import { MarketSelect } from "@/components/MarketSelect";
import { SearchField } from "@/components/SearchField";
import { Pager } from "@/components/Pager";
import Tabs from "@/components/Tabs";
import Navbar from "@/components/ui/navbar";
import { useTitle } from "@/hooks/useTitle";
import { REQUEST_SORTS } from "./RequestBoard";
import "@/styles/marketplace.css";
import "@/styles/requests-builds.css";

const PAGE_SIZE = 12;
const VIEWS = { ALL: "Active", POSTED: "Posted", CLAIMED: "Claimed", FULFILLED: "Done", HISTORY: "History" };
const SERVERS = { NA: "North America", EU: "Europe" };

export function MyOrders() {
  useTitle("My orders");
  const { user } = useAuth();
  const location = useLocation();
  const [{ server, view, sort, page, search }, update] = useOrderFilters({
    server: Object.keys(SERVERS), view: Object.keys(VIEWS), sort: Object.keys(REQUEST_SORTS),
  });
  const { requests, totalCount, ready, loading, error, notice, refresh, busyId, actions } = useRequestFeed({
    mine: true, view, server, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, sort, search: search.trim() || undefined,
  }, user?.id, { enabled: Boolean(user) });
  const pages = Math.max(1, Math.ceil((totalCount || 0) / PAGE_SIZE));
  useEffect(() => {
    if (!loading && totalCount !== undefined && page > pages) update({ page: pages });
  }, [loading, page, pages, totalCount]);

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container market-desk">
      <div className="list-heading">
        <h1>My orders</h1>
        <Link to="/requests" className="market-link">All requests</Link>
      </div>
      {!user ? <SignInFirst title="Sign in to see your orders">You’ll see what you asked for and what you agreed to deliver.</SignInFirst> : <>
        <Tabs label="Order views" value={view} options={Object.entries(VIEWS)} onChange={value => update({ view: value })} />
        <section className="market-controls is-short" role="search" aria-label="Filter your orders">
          <SearchField label="Item, set or note" value={search} onSearch={search => update({ search })} />
          <MarketSelect label="Server" value={server} options={SERVERS} onChange={server => update({ server })} />
          <MarketSelect label="Sort" value={sort} options={REQUEST_SORTS} onChange={sort => update({ sort })} />
        </section>
        <div className="market-bar"><p className="market-status" role="status">
          {loading ? "Loading your orders…" : error ? "" : `${totalCount} ${totalCount === 1 ? "order" : "orders"}`}</p></div>
        {notice && <p role="alert">{notice}</p>}
        {error && <p role="alert">{error} <button onClick={refresh} className="market-secondary">Try again</button></p>}
        {loading && !requests.length && <PlaceholderRows count={4} />}
        {ready && (requests.length ? <Results loading={loading}><div className="request-list">
          {requests.map(request => <RequestCard key={request.id} request={request} currentUser={user} {...actions} detailsFrom={location}
            isClaiming={busyId === request.id} isCanceling={busyId === request.id} />)}
        </div></Results> : !loading && <div className="market-message"><h2>{search ? "No matching orders" : "No orders here"}</h2>
          <p>{search ? "Try another name." : "Requests you post or claim show up here."}</p>
          {!search && (["ALL", "POSTED"].includes(view) ? <Link to={`/requests/new?server=${server}`} className="market-secondary">New request</Link>
            : view === "CLAIMED" && <Link to="/requests" className="market-secondary">See what players want</Link>)}</div>)}
        <Pager label="Order pages" page={page} pages={pages} onPage={page => update({ page })} />
      </>}
    </main>
  </div>;
}

export default MyOrders;
