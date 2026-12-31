import React, { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ShoppingCart, Search, RefreshCw, X, ChevronLeft, ChevronRight } from "lucide-react";
import { useOrderFilters } from "../hooks/useOrderFilters";
import { useRequestFeed } from "../hooks/useRequestFeed";
import { useAuth } from "../context/AuthContext";
import { RequestCard } from "../components/requests/RequestCard";
import Navbar from "@/components/ui/navbar";
import "@/styles/requests-builds.css";

export function MyOrders() {
  const { user } = useAuth();

  const location = useLocation();
  const [{ server, view: subTab, sort: sortOption, page: currentPage, search: searchQuery }, update] = useOrderFilters({
    server: ["NA", "EU"], view: ["ALL", "POSTED", "CLAIMED", "FULFILLED", "HISTORY"],
    sort: ["newest", "gold_desc", "gold_asc", "expiring_soon"],
  });
  const pageSize = 12;

  const { requests, totalCount, loading, error, notice, refresh, busyId, actions } = useRequestFeed({
    mine: true, view: subTab, server, limit: pageSize, offset: (currentPage - 1) * pageSize,
    sort: sortOption, search: searchQuery.trim() || undefined,
  }, user?.id, { enabled: Boolean(user) });
  const totalPages = Math.max(1, Math.ceil((totalCount || 0) / pageSize));
  useEffect(() => {
    if (totalCount !== undefined && currentPage > totalPages) update({ page: totalPages });
  }, [currentPage, totalPages, totalCount]);

  return (
    <div className="exchange-page exchange-orders">
      <Navbar />

      {/* Top Banner Header */}
      <header className="exchange-container">
        <div className="exchange-page-heading">
          <div>
            <h1>My orders</h1>
          </div>

          {/* Controls: Megaserver & Link to Public Board */}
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

            {/* Navigation to Public Requests */}
            <Link
              to="/requests"
              className="exchange-secondary"
            >
              <ShoppingCart className="size-3.5 text-primary" />
              <span>Browse requests</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="exchange-container rb-page-content">
        {!user ? (
          /* Unauthenticated State */
          <div className="page-message">
            <h2>Sign in to see your orders</h2>
            <p>You’ll see what you asked for and what you agreed to deliver.</p>
            <Link to="/login" state={{ from: location }} className="exchange-primary">Sign in</Link>
          </div>
        ) : (
          <>
            <div className="rb-order-tabs" aria-label="Order views">
              {[["ALL","Active"],["POSTED","Posted"],["CLAIMED","Claimed"],["FULFILLED","Done"],["HISTORY","History"]].map(([view, label]) =>
                <button key={view} className="exchange-secondary"
                  aria-pressed={subTab === view} onClick={() => { update({ view: view }); }}>{label}</button>
              )}
            </div>
            {totalCount !== undefined && <p>{totalCount} matching {totalCount === 1 ? "order" : "orders"}</p>}
            {notice && <p role="alert">{notice}</p>}

            {/* Filter Search & Sort Bar */}
            <div className="rb-order-filters exchange-panel" role="search" aria-label="Filter your orders">
              <div className="relative flex-1">
                <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  aria-label="Search your orders by item, set, or notes"
                  value={searchQuery}
                  onChange={(e) => { update({ search: e.target.value }); }}
                  placeholder="Item, set, or notes"
                  className="w-full pl-9 pr-8 py-2 bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                />
                {searchQuery && (
                  <button
                    onClick={() => { update({ search: "" }); }}
                    aria-label="Clear order search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-white cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="sm:w-56">
                <select
                  value={sortOption}
                  aria-label="Sort your orders"
                  onChange={(e) => { update({ sort: e.target.value }); }}
                  className="w-full py-2 px-3 bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="newest">Newest</option>
                  <option value="gold_desc">Highest offer</option>
                  <option value="gold_asc">Lowest offer</option>
                  <option value="expiring_soon">Expiring soon</option>
                </select>
              </div>
            </div>

            {/* Orders Grid */}
            {loading ? (
              <div className="py-24 text-center space-y-3">
                <RefreshCw className="size-8 animate-spin mx-auto text-primary" />
                <p className="text-sm text-muted-foreground">
                  Loading your orders…
                </p>
              </div>
            ) : error ? (
              <p role="alert">{error} <button onClick={refresh} className="exchange-secondary">Try again</button></p>
            ) : requests.length === 0 ? (
              <div className="page-message">
                <h2>No orders here</h2>
                <p>Requests you post or claim show up here.</p>
                <Link to="/requests" className="exchange-secondary">Browse requests</Link>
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
          </>
        )}
      </main>
    </div>
  );
}

export default MyOrders;
