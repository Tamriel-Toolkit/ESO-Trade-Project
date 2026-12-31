import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { fetchSystemStatus } from '@/api/api';
import SettingsMenu from './SettingsMenu';
import UserMenu from './UserMenu';
import { Coin } from '@/components/Gold';
import DevAccountModal from '../dev/DevAccountModal';

const toolLinks = [['/requests', 'Requests'], ['/builds', 'Builds'], ['/traits', 'Trait research']];
export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [sync, setSync] = useState({ status: 'checking' });
  const toolsRef = useRef(null);
  const toggleRef = useRef(null);
  const location = useLocation();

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

  useEffect(() => { setOpen(false); }, [location.key]);
  useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (!toolsRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  return <>
    <header className="exchange-nav market-nav">
      <div className="exchange-container market-nav-inner">
        <Link to="/" aria-label="ESO Marketplace home" aria-current={location.pathname === '/' ? 'page' : undefined}
          className="market-wordmark"><Coin size={24} />ESO Marketplace</Link>
        <nav aria-label="Main navigation" className="market-links">
          <NavLink to="/marketplace">Marketplace</NavLink>
          <div className="market-tools" ref={toolsRef}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
            onKeyDown={event => { if (event.key === 'Escape' && open) { setOpen(false); toggleRef.current.focus(); } }}>
            <button type="button" aria-expanded={open} aria-controls="tool-links" ref={toggleRef}
              onClick={() => setOpen(!open)}>Tools <ChevronDown size={14} aria-hidden="true" /></button>
            {open && <div className="market-tools-list" id="tool-links">
              {toolLinks.map(([path, label]) => <NavLink key={path} end to={path}>{label}</NavLink>)}
              <NavLink className="mobile-contribute" to="/contribute">Share listings</NavLink>
            </div>}
          </div>
          <NavLink to="/contribute" className="desktop-contribute">Share listings</NavLink>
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
