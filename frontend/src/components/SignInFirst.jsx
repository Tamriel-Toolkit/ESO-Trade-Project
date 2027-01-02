import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';

/** Checks again who is signed in. The site also does this by itself, less often each time. */
export function CheckAgain({ className = 'market-secondary' }) {
  const { refreshUser } = useAuth();
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    await refreshUser();
    setBusy(false);
  }
  return <button type="button" className={className} disabled={busy} onClick={check}>{busy ? 'Checking…' : 'Try again'}</button>;
}

/** Stands in for a page that needs an account. Only says "sign in" when the server said nobody is. */
export default function SignInFirst({ title, heading: Heading = 'h2', waiting = null, children }) {
  const { loading, unsure } = useAuth();
  const location = useLocation();
  if (loading) return waiting;
  if (unsure) return <div role="alert" className="market-message"><Heading>Couldn’t check if you’re signed in</Heading>
    <p>The site may be busy, or you may be offline.</p><CheckAgain /></div>;
  return <div className="market-message"><Heading>{title}</Heading>{children && <p>{children}</p>}
    <Link to="/login" state={{ from: location }} className="market-secondary character-sign-in">Sign in</Link></div>;
}
