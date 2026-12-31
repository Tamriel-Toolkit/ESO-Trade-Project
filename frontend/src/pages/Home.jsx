import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import fetchCategories, { fetchMarketListings } from '../api/api';
import { MarketTable } from '../components/MarketOffer';
import CategoryTabs from '../components/CategoryTabs';
import { useTheme } from '../components/theme-provider';
import '../styles/marketplace.css';
import '../styles/home.css';

export default function Home() {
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
      <h1>Search guild trader listings</h1>
      <form role="search" onSubmit={search} className="market-search-line home-search">
        <input id="home-item" type="search" aria-label="Item name" placeholder="Item name" value={query} maxLength={160} onChange={event => setQuery(event.target.value)} />
        <button type="submit">Search</button>
      </form>
      <section aria-labelledby="categories-title">
        <h2 id="categories-title">Categories</h2>
        {categories?.length ? <CategoryTabs categories={categories} linkFor={category => `/marketplace?${new URLSearchParams({ ...market, category })}`} /> : <p role="status">{categories === null ? 'Loading…' : 'Couldn’t load categories. You can still search.'}</p>}
      </section>
      {recent.length > 0 && <section aria-labelledby="recent-title">
        <div className="home-heading"><h2 id="recent-title">Newest listings</h2>
          <Link to={`/marketplace?${new URLSearchParams(market)}`}>See all</Link></div>
        <MarketTable label="Newest listings" items={recent} linkFor={(item, name) => `/marketplace?${new URLSearchParams({ ...market, search: name })}`} />
      </section>}
    </main>
  </div>;
}
