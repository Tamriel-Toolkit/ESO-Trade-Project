import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { fetchSystemStatus } from '@/api/api';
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
export default function Navbar() {
  const [devOpen, setDevOpen] = useState(false);
  const [sync, setSync] = useState({ status: 'checking' });
  const { pathname } = useLocation();

  useEffect(() => {
    let active = true;
    fetchSystemStatus().then(result => {
      if (!active) return;
      const value = result?.latest_scan_at;
      const scan = value && new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
      setSync(result?.success ? {
        status: 'online', latestScan: scan && Number.isFinite(scan.getTime()) ? scan.toLocaleString() : 'No listings yet',
        listingsCount: result.active_listings,
      } : { status: 'offline' });
    }).catch(() => { if (active) setSync({ status: 'offline' }); });
    return () => { active = false; };
  }, []);

  return <>
    <header className="exchange-nav market-nav">
      <div className="exchange-container market-nav-inner">
        <Link to="/" aria-label="ESO Marketplace home" aria-current={pathname === '/' ? 'page' : undefined}
          className="market-wordmark"><Coin size={24} />ESO Marketplace</Link>
        <nav aria-label="Main navigation" className="market-links">
          {SECTIONS.map(([to, label, paths]) => <Link key={to} to={to}
            aria-current={paths.some(path => pathname === path || pathname.startsWith(`${path}/`)) ? 'page' : undefined}>{label}</Link>)}
        </nav>
        <div className="market-utilities">
          <SettingsMenu syncStatus={sync} onOpenDevModal={() => setDevOpen(true)} />
          <UserMenu />
        </div>
      </div>
    </header>
    {!import.meta.env.PROD && <DevAccountModal isOpen={devOpen} onClose={() => setDevOpen(false)} />}
  </>;
}
