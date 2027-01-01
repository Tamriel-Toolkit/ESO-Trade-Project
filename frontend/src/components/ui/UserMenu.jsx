import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { User, LogIn, UserPlus, LogOut, Shield, Package, Flag, ChevronRight } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { EsoTooltip } from "@/components/ui/tooltip";

export default function UserMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const menuRef = useRef(null);
  const { user, logout } = useAuth();
  const location = useLocation();

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Close dropdown on route change
  useEffect(() => {
    setIsOpen(false);
  }, [location.key]);

  return (
    <div className="exchange-user-menu relative" ref={menuRef}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false); }}
      onKeyDown={(event) => { if (event.key === 'Escape' && isOpen) { event.preventDefault(); event.stopPropagation(); setIsOpen(false); menuRef.current?.querySelector('button')?.focus(); } }}>
      {/* Profile Icon Trigger Button */}
      <EsoTooltip content="Account menu" side="bottom">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          aria-label="Account menu"
          aria-expanded={isOpen}
          aria-controls="account-popover"
          className="nav-icon-button"
        >
          {user ? (
            <span>{user.username.charAt(0).toUpperCase()}</span>
          ) : (
            <User className="size-4.5" />
          )}
        </button>
      </EsoTooltip>

      {/* Popover Dropdown Menu */}
      {isOpen && (
        <div id="account-popover" className="exchange-account-popover absolute right-0 mt-2 bg-card border border-input z-50">
          {user ? (
            /* Authenticated User Menu */
            <div>
              {/* User Header */}
              <div className="px-4 py-3 border-b border-border bg-recess">
                <div className="min-w-0 break-words">
                  <span className="text-sm font-bold text-foreground block break-all">
                    @{user.username}
                  </span>
                  <span className="text-xs font-mono text-muted-foreground block break-all">
                    {user.email}
                  </span>
                </div>
              </div>

              {/* Navigation Actions */}
              <div className="p-2 space-y-1">
                <Link
                  to="/characters"
                  aria-current={location.pathname === '/characters' ? 'page' : undefined}
                  className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="size-3.5 text-primary" />
                    <span>Characters</span>
                  </span>
                  <ChevronRight className="size-3 text-muted-foreground" />
                </Link>

                <Link
                  to="/account"
                  aria-current={location.pathname === '/account' ? 'page' : undefined}
                  className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <User className="size-3.5 text-primary" />
                    <span>Account</span>
                  </span>
                  <ChevronRight className="size-3 text-muted-foreground" />
                </Link>

                <Link
                  to="/my-orders"
                  aria-current={['/my-orders', '/requests/my-orders'].includes(location.pathname) ? 'page' : undefined}
                  className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Package className="size-3.5 text-primary" />
                    <span>My orders</span>
                  </span>
                  <ChevronRight className="size-3 text-muted-foreground" />
                </Link>

                {user.role === 'admin' && <Link
                  to="/moderation"
                  aria-current={location.pathname === '/moderation' ? 'page' : undefined}
                  className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Flag className="size-3.5 text-primary" />
                    <span>Reports</span>
                  </span>
                  <ChevronRight className="size-3 text-muted-foreground" />
                </Link>}
              </div>

              {/* Sign Out Action */}
              <div className="p-2 border-t border-border">
                <button
                  type="button"
                  onClick={async () => {
                    const { success } = await logout();
                    setSignOutFailed(!success);
                    if (!success) return;
                    setIsOpen(false);
                    menuRef.current?.querySelector('button')?.focus();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-400 hover:text-red-300 hover:bg-red-950/20 font-semibold transition-colors cursor-pointer"
                >
                  <LogOut className="size-3.5 text-red-400" />
                  <span>Sign Out</span>
                </button>
                {signOutFailed && <p role="alert" className="px-3 py-1 text-xs">Couldn’t sign out. Try again.</p>}
              </div>
            </div>
          ) : (
            /* Unauthenticated Guest Menu */
            <div>
              {/* Guest Header */}
              <div className="px-4 py-3 border-b border-border bg-recess">
                <div className="flex items-center gap-2">
                  <User className="size-4 text-primary" />
                  <span className="text-xs font-bold text-foreground">
                    Not signed in
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Sign in for saved searches, characters and orders.
                </p>
              </div>

              {/* Auth Actions */}
              <div className="p-3 space-y-2">
                <Link
                  to="/login"
                  state={{ from: location }}
                  className="w-full py-2 px-3 bg-primary hover:bg-primary text-recess font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogIn className="size-3.5" />
                  <span>Sign In</span>
                </Link>

                <Link
                  to="/login"
                  state={{ from: location, defaultTab: 'register' }}
                  className="w-full py-2 px-3 bg-secondary hover:bg-secondary border border-border hover:border-primary/40 text-foreground font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <UserPlus className="size-3.5 text-primary" />
                  <span>Create Account</span>
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
