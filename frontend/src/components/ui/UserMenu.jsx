import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { User } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { CheckAgain } from '@/components/SignInFirst';

export default function UserMenu() {
  const [open, setOpen] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const menuRef = useRef(null);
  const buttonRef = useRef(null);
  const { user, unsure, logout } = useAuth();
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location.key]);
  useEffect(() => {
    if (!open) return;
    const dismiss = event => { if (!menuRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  async function signOut() {
    const { success } = await logout();
    setSignOutFailed(!success);
    if (!success) return;
    setOpen(false);
    buttonRef.current?.focus();
  }

  return <div className="account-menu" ref={menuRef}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); buttonRef.current?.focus(); } }}>
    <button type="button" ref={buttonRef} className={user ? 'nav-icon-button nav-initial' : 'nav-icon-button'} aria-label="Account menu" title="Account" aria-expanded={open}
      aria-controls="account-popover" onClick={() => setOpen(!open)}>
      {user ? <span aria-hidden="true">{user.username.charAt(0).toUpperCase()}</span> : <User size={18} aria-hidden="true" />}</button>
    {open && <div id="account-popover" className="account-popover">
      {user ? <>
        <p><strong>{user.username}</strong><small>{user.email}</small></p>
        <NavLink to="/characters">Characters</NavLink>
        <NavLink to="/my-orders">My orders</NavLink>
        <NavLink to="/account">Account</NavLink>
        {user.role === 'admin' && <NavLink to="/moderation">Reports</NavLink>}
        <button type="button" className="account-sign-out" onClick={signOut}>Sign out</button>
        {signOutFailed && <p role="alert">Couldn’t sign out. Try again.</p>}
      </> : unsure ? <>
        <p role="alert">Couldn’t check if you’re signed in.</p>
        <CheckAgain className="exchange-primary" />
      </> : <>
        <p>Sign in to compare your characters with builds and save searches.</p>
        <Link to="/login" state={{ from: location }} className="exchange-primary">Sign in</Link>
        <Link to="/login" state={{ from: location, defaultTab: 'register' }} className="exchange-secondary">Create account</Link>
      </>}
    </div>}
  </div>;
}
