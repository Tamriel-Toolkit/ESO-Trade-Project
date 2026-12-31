import React, { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Search, Plus, X, ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { RequestCard } from "../components/requests/RequestCard";
import { RequestModal } from "../components/requests/RequestModal";
import { useOrderFilters } from "../hooks/useOrderFilters";
import { useRequestFeed } from "../hooks/useRequestFeed";
import Navbar from "@/components/ui/navbar";
import "@/styles/requests-builds.css";

const CATEGORIES = [
  "All categories",
  "Weapons",
  "Apparel",
  "Jewelry",
  "Consumables",
  "Materials",
  "Glyphs",
  "Furnishings",
  "Miscellaneous"
];

export function RequestBoard() {
  const { user } = useAuth();

  const [{ server, type: selectedType, category: selectedCategory, status: selectedStatus,
    sort: sortOption, page: currentPage, search: searchQuery }, update] = useOrderFilters({
      server: ["NA", "EU"], type: ["ALL", "CRAFTING", "WTB"], category: CATEGORIES,
      status: ["ACTIVE", "OPEN", "IN_PROGRESS", "COMPLETED", "FULFILLED", "ALL"],
      sort: ["newest", "gold_desc", "gold_asc", "expiring_soon", "quality_desc"],
    });
  const pageSize = 12;

  // Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const location = useLocation();
  const { requests, totalCount, loading, error, notice, refresh, busyId, actions } = useRequestFeed({
    server, limit: pageSize, offset: (currentPage - 1) * pageSize,
    status: selectedStatus === "ACTIVE" ? "OPEN,IN_PROGRESS,COMPLETED" : selectedStatus,
    request_type: selectedType === "ALL" ? undefined : selectedType,
    category: selectedCategory === "All categories" ? undefined : selectedCategory,
    search: searchQuery.trim() || undefined, sort: sortOption,
  }, user?.id);
  const totalPages = Math.max(1, Math.ceil((totalCount || 0) / pageSize));
  useEffect(() => {
    if (totalCount !== undefined && currentPage > totalPages) update({ page: totalPages });
  }, [currentPage, totalCount, totalPages]);

  const handleResetFilters = () => update({ type: "ALL", category: "All categories", status: "ACTIVE", sort: "newest", search: "" });

  return (
    <div className="exchange-page exchange-requests">
      <Navbar />

      {/* Top Banner Header */}
      <header className="exchange-container">
        <div className="exchange-page-heading">
          <div>
            <h1>Requests</h1>
          </div>

          {/* Controls: Megaserver & Post Request CTA */}
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            {/* Server Selector */}
            <div className="rb-server-toggle" aria-label="Server">
              <button
                onClick={() => { update({ server: "NA" }); }}
                aria-pressed={server === "NA"}
                className={`px-3 py-1.5 text-sm font-bold transition-all cursor-pointer ${
                  server === "NA"
                    ? "bg-primary text-black font-semibold"
                    : "text-muted-foreground hover:text-white"
                }`}
              >
                NA
              </button>
              <button
                onClick={() => { update({ server: "EU" }); }}
                aria-pressed={server === "EU"}
                className={`px-3 py-1.5 text-sm font-bold transition-all cursor-pointer ${
                  server === "EU"
                    ? "bg-primary text-black font-semibold"
                    : "text-muted-foreground hover:text-white"
                }`}
              >
                EU
              </button>
            </div>

            {/* Post Request CTA */}
            {user ? <button
              onClick={() => setIsModalOpen(true)}
              className="exchange-primary"
            >
              <Plus className="size-4" />
              <span>Post request</span>
            </button> : <Link to="/login" state={{ from: location }} className="exchange-primary">Sign in to post</Link>}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="exchange-container rb-page-content">
        {/* Feed Header Bar & Link to My Orders */}
        <div className="rb-section-heading">
          <div className="flex items-center gap-2">
            <span className="text-sm tabular-nums text-muted-foreground ">
              {totalCount !== undefined && `${totalCount} ${totalCount === 1 ? "request" : "requests"}`}
            </span>
          </div>

          <Link
            to="/my-orders"
            className="exchange-secondary"
          >
            <span>My orders</span>
          </Link>
        </div>

        {/* Dynamic Filter Controls Bar */}
        <div className="rb-request-filters exchange-panel" role="search" aria-label="Filter requests">
          {/* Search Query */}
          <div className="relative rb-request-search">
            <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              aria-label="Search requests by item or set"
              value={searchQuery}
              onChange={(e) => { update({ search: e.target.value }); }}
              placeholder="Item or set"
              className="w-full pl-9 pr-8 py-2 bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                onClick={() => { update({ search: "" }); }}
                aria-label="Clear request search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-white cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {/* Type Filter */}
          <div>
            <select
              value={selectedType}
              aria-label="Request type"
              onChange={(e) => { update({ type: e.target.value }); }}
              className="w-full py-2 px-3 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary"
            >
              <option value="ALL">All types</option>
              <option value="CRAFTING">Crafted gear</option>
              <option value="WTB">Items and materials</option>
            </select>
          </div>

          {/* Category Filter */}
          <div>
            <select
              value={selectedCategory}
              aria-label="Request category"
              onChange={(e) => { update({ category: e.target.value }); }}
              className="w-full py-2 px-3 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={selectedStatus}
              aria-label="Request status"
              onChange={(e) => { update({ status: e.target.value }); }}
              className="w-full py-2 px-3 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary"
            >
              <option value="ACTIVE">Open and claimed</option>
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="COMPLETED">Sent</option>
              <option value="FULFILLED">Done</option>
              <option value="ALL">All</option>
            </select>
          </div>

          {/* Sort Filter */}
          <div>
            <select
              value={sortOption}
              aria-label="Sort requests"
              onChange={(e) => { update({ sort: e.target.value }); }}
              className="w-full py-2 px-3 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary"
            >
              <option value="newest">Newest</option>
              <option value="gold_desc">Highest offer</option>
              <option value="gold_asc">Lowest offer</option>
              <option value="expiring_soon">Expiring soon</option>
              <option value="quality_desc">Highest quality</option>
            </select>
          </div>
        </div>

        {notice && <p role="alert">{notice}</p>}
        {loading ? (
          <p className="page-message">Loading requests…</p>
        ) : error ? (
          <p role="alert">{error} <button className="exchange-secondary" onClick={refresh}>Try again</button></p>
        ) : requests.length === 0 ? (
          <div className="page-message">
            <h2>No requests</h2>
            <p>Try another name or remove a filter.</p>
            <button className="exchange-secondary" onClick={handleResetFilters}>Clear filters</button>
          </div>
        ) : (
          <div className="rb-request-grid">
            {requests.map((req) => (
              <RequestCard
                key={req.id}
                request={req}
                currentUser={user}
                {...actions} detailsFrom={location}
                isClaiming={busyId === req.id} isCanceling={busyId === req.id}
              />
            ))}
          </div>
        )}

        {/* Pagination Bar */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border pt-4 px-2">
            <span className="text-sm text-muted-foreground">
              Page <strong className="text-white tabular-nums">{currentPage}</strong> of {totalPages}
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={() => update({ page: currentPage - 1 })}
                aria-label="Previous page"
                disabled={currentPage === 1}
                className="p-1.5 bg-card border border-border hover:border-primary disabled:opacity-40 disabled:cursor-not-allowed text-sm cursor-pointer transition-colors"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                onClick={() => update({ page: currentPage + 1 })}
                aria-label="Next page"
                disabled={currentPage === totalPages}
                className="p-1.5 bg-card border border-border hover:border-primary disabled:opacity-40 disabled:cursor-not-allowed text-sm cursor-pointer transition-colors"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Create Request Modal */}
      <RequestModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        defaultServer={server}
        onRequestCreated={refresh}
      />
    </div>
  );
}

export function RequestDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const from = location.state?.from;
  const back = ["/my-orders", "/requests/my-orders", "/requests"].includes(from?.pathname) ? from : "/requests";
  const { requests, loading, error, notice, refresh, busyId, actions } = useRequestFeed({}, user?.id, { detailId: id });
  return <div className="exchange-page"><Navbar /><main className="exchange-container rb-page-content">
    <Link to={back} className="exchange-secondary">Back to requests</Link>
    <h1>Request details</h1>
    {notice && <p role="alert">{notice}</p>}
    {loading ? <p role="status">Loading request…</p> : error ?
      <p role="alert">{error} <button onClick={refresh} className="exchange-secondary">Try again</button></p> :
      <RequestCard request={requests[0]} currentUser={user} {...actions} loginFrom={location}
        isClaiming={busyId !== null} isCanceling={busyId !== null} />}
  </main></div>;
}

export default RequestBoard;
