import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { fetchSystemStatus } from '@/api/api';
import { useSlidingMark } from '@/hooks/useSlidingMark';
import SettingsMenu from './SettingsMenu';
import UserMenu from './UserMenu';
import { Coin } from '@/components/Gold';
import DevAccountModal from '../dev/DevAccountModal';

// The pages that belong to each section, so a detail page still marks where you are.
const SECTIONS = [
  ['/marketplace', 'Prices', ['/marketplace']],
  ['/builds', 'Builds', ['/builds']],
  ['/characters', 'Characters', ['/characters', '/traits']],
  ['/contribute', 'Share listings', ['/contribute']],
];
// Each page has its own header, so where the mark was is kept here.
const place = {};

export default function Navbar() {
  const [devOpen, setDevOpen] = useState(false);
  const [sync, setSync] = useState({ status: 'checking' });
  const { pathname } = useLocation();
  const nav = useSlidingMark('[aria-current]', pathname, place);

  // Only Settings shows this, so only opening it asks the server.
  async function checkServer() {
    const result = await fetchSystemStatus().catch(() => null);
    const value = result?.latest_scan_at;
    const scan = value && new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
    setSync(result?.success ? {
      status: 'online', latestScan: scan && Number.isFinite(scan.getTime()) ? scan.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'No listings yet',
      listingsCount: result.active_listings,
    } : { status: 'offline' });
  }

  return <>
    <header className="exchange-nav market-nav">
      <div className="exchange-container market-nav-inner">
        <Link to="/" aria-label="ESO Marketplace home" aria-current={pathname === '/' ? 'page' : undefined}
          className="market-wordmark"><Coin size={24} />ESO Marketplace</Link>
        <nav ref={nav} aria-label="Main navigation" className="market-links">
          {SECTIONS.map(([to, label, paths]) => <Link key={to} to={to}
            aria-current={paths.some(path => pathname === path || pathname.startsWith(`${path}/`)) ? 'page' : undefined}>{label}</Link>)}
        </nav>
        <div className="market-utilities">
          <SettingsMenu syncStatus={sync} onOpen={checkServer} onOpenDevModal={() => setDevOpen(true)} />
          <UserMenu />
        </div>
      </div>
    </header>
    {!import.meta.env.PROD && <DevAccountModal isOpen={devOpen} onClose={() => setDevOpen(false)} />}
  </>;
}
