import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import { useTitle } from '../hooks/useTitle';
import fetchCategories, { fetchBuilds, fetchCharacters, fetchMarketListings, fetchTradeRequests } from '../api/api';
import { useAuth } from '../context/AuthContext';
import { lastShopping } from '../lib/shoppingMemory';
import { itemUrl } from '../lib/marketplaceFilters';
import Gold from '../components/Gold';
import ClassEmblem from '../components/ClassEmblem';
import { ItemSlot } from '../components/builds/GearSheet';
import { BuildCost, useBuildCosts } from '../components/builds/BuildCost';
import { GearStrip } from '../components/builds/PieceCount';
import { requestSpecs, timeLeft, totalOffer } from '../lib/requests';
import { MarketTable } from '../components/MarketOffer';
import ItemSearch from '../components/ItemSearch';
import CategoryTabs from '../components/CategoryTabs';
import { useTheme } from '../components/theme-provider';
import '../styles/marketplace.css';
import '../styles/build-page.css';
import '../styles/home.css';

/** Back to the build this person shopped for last, with what is left to buy. */
function Continue({ last: { build, character } }) {
  const cost = useBuildCosts([build], character.id)[build.id];
  return <Link className="home-continue" to={`/builds/${build.id}?character=${character.id}`}>
    <small>Continue</small><span>{build.title}</span><small>for {character.name}</small>
    <small className="home-left">{!cost ? "\u00a0" : cost.needed ? <BuildCost cost={cost} left /> : "Every piece is worn"}</small></Link>;
}

function GearShopping() {
  const { user } = useAuth();
  const [builds, setBuilds] = useState([]);
  const [characters, setCharacters] = useState([]);
  const [none, setNone] = useState(false);
  useEffect(() => {
    let active = true;
    // The examples people can buy the most pieces of.
    fetchBuilds({ sort: 'examples', limit: 12 }).then(result => {
      if (active) setBuilds([...(result?.builds || [])].sort((a, b) => b.is_curated - a.is_curated || b.tradeable_items - a.tradeable_items).slice(0, 4));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    setCharacters([]);
    setNone(false);
    if (user) fetchCharacters().then(result => { if (active) { setCharacters(result?.characters || []); setNone(Boolean(result?.success && !result.characters.length)); } }).catch(() => {});
    return () => { active = false; };
  }, [user?.id]);
  const costs = useBuildCosts(builds);
  const last = user && lastShopping(user.id);
  if (!builds.length && !characters.length) return null;
  return <section aria-labelledby="gear-shopping-title">
    <div className="home-heading"><h2 id="gear-shopping-title">Shop for a build</h2><Link to="/builds">All builds</Link></div>
    <p>{none ? <>See what a build costs and who sells it. <Link to="/characters">Add your characters</Link> to leave out what they already wear.</> : user ? 'See what a character is missing, what it costs and who sells it.' : 'See what a build costs and which traders sell it. No account needed.'}</p>
    {last && <Continue last={last} />}
    {characters.length > 0 && <p className="home-characters">Start with {characters.slice(0, 6).map(({ id, name }) => <Link key={id} to={`/characters/${id}`}>{name}</Link>)}</p>}
    <ul className="home-builds">{builds.map(build => <li key={build.id}>
      <Link to={`/builds/${build.id}`}>{build.title}</Link>
      <small><ClassEmblem name={build.class} />{build.class === 'All' ? 'Any class' : build.class}, {build.role}</small>
      <small>{costs[build.id] ? <BuildCost cost={costs[build.id]} /> : `${build.tradeable_items} of ${build.total_items} pieces can be bought`}</small>
      <GearStrip pieces={build.pieces} />
    </li>)}</ul>
  </section>;
}

/** One listing per item, the most gold saved first. */
function bestDeals(listings) {
  const best = new Map();
  const saved = item => item.typical_price - item.price;
  for (const item of listings) {
    if (item.typical_price && !(saved(best.get(item.item_name) || { typical_price: 0, price: 0 }) >= saved(item))) best.set(item.item_name, item);
  }
  return [...best.values()].sort((a, b) => saved(b) - saved(a)).slice(0, 6);
}

function GoodDeals() {
  const [deals, setDeals] = useState([]);
  useEffect(() => {
    let active = true;
    fetchMarketListings({ limit: 50, offset: 0, server: 'NA', platform: 'PC', sort: 'value_index', deals_only: true, min_value_index: 1.25 })
      .then(result => { if (active && Array.isArray(result?.listings)) setDeals(bestDeals(result.listings)); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (deals.length < 3) return null;
  return <section aria-labelledby="deals-title">
    <div className="home-heading"><h2 id="deals-title">Good deals</h2>
      <Link to="/marketplace?server=NA&platform=PC&deals=1&min_value_index=1.25&sort=value_index">All deals</Link></div>
    <ul className="home-deals">{deals.map(item => <li key={item.listing_id}>
      <ItemSlot item={item} size="tile" />
      <Link className={`quality-${item.quality}`} to={itemUrl(item, item.server)}>{item.item_name}</Link>
      <b><Gold value={item.price} /></b>
      <small>{Math.round((1 - item.price / item.typical_price) * 100)}% below usual</small>
      <small>{item.location || 'Unknown location'}</small>
    </li>)}</ul>
  </section>;
}

/** What a signed-in person should know about one of their orders, or nothing while they only wait. */
function orderNews(order, userId) {
  const mine = order.user_id === userId;
  if (mine && order.status === 'COMPLETED') return 'Sent to you. Confirm it when it arrives.';
  if (mine && order.status === 'IN_PROGRESS') return `Claimed by ${order.claimed_by_handle || 'a player'}, who will mail it to you.`;
  if (!mine && order.status === 'IN_PROGRESS') return `Mail it to ${order.buyer_display_handle || 'the buyer'}${order.claim_expires_at ? `, ${timeLeft(order.claim_expires_at)}` : ''}.`;
  return '';
}

function MovingOrders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  useEffect(() => {
    let active = true;
    setOrders([]);
    if (user) fetchTradeRequests({ mine: true, limit: 50 }).then(result => { if (active) setOrders(result?.requests || []); }).catch(() => {});
    return () => { active = false; };
  }, [user?.id]);
  const moving = orders.map(order => ({ ...order, news: orderNews(order, user?.id) })).filter(order => order.news);
  if (!moving.length) return null;
  return <section aria-labelledby="orders-title">
    <div className="home-heading"><h2 id="orders-title">Your orders</h2><Link to="/my-orders">My orders</Link></div>
    <ul className="home-orders">{moving.slice(0, 3).map(order => <li key={order.id}>
      <ItemSlot item={{ item_icon: order.icon_url, quality: order.quality }} size="small" />
      <div><Link className={`quality-${order.quality || 1}`} to={`/requests/${order.id}`}>{order.quantity > 1 && `${order.quantity.toLocaleString()} × `}{order.item_name}</Link>
        <small>{order.news}</small></div>
    </li>)}</ul>
  </section>;
}

/** What other players are asking for. Hidden while nobody is. */
function OpenRequests({ server }) {
  const [requests, setRequests] = useState([]);
  useEffect(() => {
    let active = true;
    setRequests([]);
    fetchTradeRequests({ server, status: 'OPEN', limit: 6, sort: 'newest' })
      .then(result => { if (active) setRequests(result?.requests || []); }).catch(() => {});
    return () => { active = false; };
  }, [server]);
  if (!requests.length) return null;
  return <section aria-labelledby="requests-title">
    <div className="home-heading"><h2 id="requests-title">Players want to buy</h2><Link to={`/requests?server=${server}`}>All requests</Link></div>
    <ul className="home-deals home-requests">{requests.map(request => <li key={request.id}>
      <ItemSlot item={{ item_icon: request.icon_url, quality: request.quality }} size="tile" />
      <Link className={`quality-${request.quality || 1}`} to={`/requests/${request.id}`}>{request.quantity > 1 && `${request.quantity.toLocaleString()} × `}{request.item_name}</Link>
      <b><Gold value={totalOffer(request)} /></b>
      <small>{requestSpecs(request).slice(1, 3).join(', ')}</small>
    </li>)}</ul>
  </section>;
}

export default function Home() {
  useTitle('');
  const navigate = useNavigate();
  const { platform, serverLocation } = useTheme();
  const market = { platform, server: serverLocation };
  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState(null);
  const [recent, setRecent] = useState([]);
  const hasListings = platform === 'PC' && serverLocation === 'NA';

  useEffect(() => {
    let active = true;
    fetchCategories().then(data => {
      if (active) setCategories(Object.keys(data || {}));
    }).catch(() => {
      if (active) setCategories([]);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setRecent([]);
    if (hasListings) fetchMarketListings({ limit: 8, offset: 0, server: 'NA', platform: 'PC', sort: 'newest' })
      .then(result => { if (active && Array.isArray(result?.listings)) setRecent(result.listings); }).catch(() => {});
    return () => { active = false; };
  }, [hasListings]);

  function search(event) {
    event.preventDefault();
    const params = new URLSearchParams(market);
    if (query.trim()) params.set('search', query.trim());
    navigate(`/marketplace?${params}`);
  }

  return <div className="exchange-page">
    <Navbar />
    <main className="exchange-container exchange-home">
      <h1>Find your gear and what it costs</h1>
      <form role="search" onSubmit={search} className="home-search">
        <ItemSearch id="home-item" aria-label="Item or set name" placeholder="Item or set name" value={query} onChange={setQuery} server={serverLocation} suggest={platform === 'PC'} />
      </form>
      <section aria-label="Categories" className="home-categories">
        {categories?.length ? <CategoryTabs categories={categories} linkFor={category => `/marketplace?${new URLSearchParams({ ...market, category })}`} /> : <p role="status">{categories === null ? 'Loading…' : 'Couldn’t load categories. You can still search.'}</p>}
      </section>
      <MovingOrders />
      <GearShopping />
      {hasListings && <GoodDeals />}
      <OpenRequests server={serverLocation} />
      {recent.length > 0 && <section aria-labelledby="recent-title">
        <div className="home-heading"><h2 id="recent-title">Newest listings</h2>
          <Link to={`/marketplace?${new URLSearchParams(market)}`}>See all</Link></div>
        <MarketTable label="Newest listings" items={recent} linkFor={item => itemUrl(item, item.server)} />
      </section>}
    </main>
  </div>;
}
