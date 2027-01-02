import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import { useTitle } from '../hooks/useTitle';
import { PasswordField } from '../components/PasswordField';
import { useAuth } from '../context/AuthContext';
import { CheckAgain } from '@/components/SignInFirst';
import { changePassword, confirmEmail, deleteAccount, exportAccount, requestPasswordReset, resetPassword, sendEmailLink } from '../api/api';

function Page({ title, wide, children }) {
  useTitle(title);
  return <div className={wide ? 'exchange-page exchange-auth is-account' : 'exchange-page exchange-auth'}>
    <Navbar />
    <main className="exchange-container auth-page"><h1>{title}</h1>{children}</main>
  </div>;
}

/** Runs one request at a time and keeps its result. */
function useRequest() {
  const [state, setState] = useState({});
  async function run(request, done) {
    setState({ busy: true });
    const result = await request();
    if (result.success) await done?.();
    setState(result.success ? { done: true } : { error: result.error || 'Something went wrong. Try again.' });
    return result.success;
  }
  return { ...state, run, fail: error => setState({ error }) };
}

function Password({ label, name, value, onChange, ...input }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return <PasswordField id={id} label={label} name={name} visible={visible} onToggle={() => setVisible(!visible)}
    value={value} onChange={event => onChange(event.target.value)} maxLength={128} {...input} />;
}

function Email({ label, value, onChange, ...input }) {
  const id = useId();
  return <div className="auth-field"><label htmlFor={id}>{label}</label>
    <input id={id} type="email" autoComplete="email" maxLength={255} value={value} onChange={event => onChange(event.target.value)} {...input} /></div>;
}

const Failure = ({ children }) => children ? <p role="alert" className="auth-error">{children}</p> : null;
const problemWith = (password, repeat) => password.length < 8 ? 'Password must be at least 8 characters.' : password !== repeat ? 'Passwords do not match.' : '';

// Links carry their secret after the #. It is read once and then removed from the address bar and history.
function useLinkSecret() {
  const { hash, pathname } = useLocation();
  const [secret] = useState(() => hash.slice(1));
  useEffect(() => { if (hash) window.history.replaceState(window.history.state, '', pathname); }, [hash, pathname]);
  return secret;
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const request = useRequest();
  if (request.done) return <Page title="Check your email">
    <p role="status">If an account uses {email.trim()}, a link to choose a new password is on its way. It works for one hour.</p>
    <p className="auth-note">Nothing after a few minutes? Check your spam folder, then try again.</p>
    <Link to="/login" className="exchange-secondary">Back to sign in</Link>
  </Page>;
  return <Page title="Forgot your password?">
    <p>Enter your email and we’ll send you a link to choose a new one.</p>
    <Failure>{request.error}</Failure>
    <form onSubmit={event => { event.preventDefault(); request.run(() => requestPasswordReset(email.trim())); }}>
      <Email label="Email" value={email} onChange={setEmail} required autoFocus disabled={request.busy} />
      <button type="submit" className="exchange-primary" disabled={request.busy}>{request.busy ? 'Please wait…' : 'Send link'}</button>
      <Link to="/login" className="auth-link">Back to sign in</Link>
    </form>
  </Page>;
}

export function ResetPassword() {
  const secret = useLinkSecret();
  const { refreshUser } = useAuth();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const request = useRequest();
  if (!secret) return <Page title="This link isn’t complete">
    <p>Open the whole link from the email, or ask for a new one.</p>
    <Link to="/forgot-password" className="exchange-secondary">Send a new link</Link>
  </Page>;
  if (request.done) return <Page title="Password changed">
    <p role="status">Sign in with your new password. If you use the uploader, make a new upload key in Settings.</p>
    <Link to="/login" className="exchange-primary">Sign in</Link>
  </Page>;
  return <Page title="Choose a new password">
    <Failure>{request.error}</Failure>
    <form onSubmit={event => {
      event.preventDefault();
      const problem = problemWith(password, repeat);
      if (problem) request.fail(problem); else request.run(() => resetPassword(secret, password), refreshUser);
    }}>
      <Password label="New password" name="new password" value={password} onChange={setPassword} autoComplete="new-password" disabled={request.busy} />
      <Password label="Repeat new password" name="repeated password" value={repeat} onChange={setRepeat} autoComplete="new-password" disabled={request.busy} />
      <p className="auth-note">This signs you out everywhere and removes your upload keys.</p>
      <button type="submit" className="exchange-primary" disabled={request.busy}>{request.busy ? 'Please wait…' : 'Change password'}</button>
      <Link to="/forgot-password" className="auth-link">Send a new link</Link>
    </form>
  </Page>;
}

export function ConfirmEmail() {
  const secret = useLinkSecret();
  const { refreshUser } = useAuth();
  const [result, setResult] = useState(secret ? null : { success: false, error: 'Open the whole link from the email.' });
  // The link works once, so it must not be sent twice when React runs effects twice in development.
  const sent = useRef(false);
  useEffect(() => {
    if (!secret || sent.current) return;
    sent.current = true;
    confirmEmail(secret).then(async answer => { if (answer.success) await refreshUser(); setResult(answer); });
  }, [secret, refreshUser]);
  if (!result) return <Page title="Confirming your email"><p role="status">Please wait…</p></Page>;
  if (result.success) return <Page title="Email confirmed"><p role="status">You can use this address to reset your password.</p>
    <Link to="/marketplace" className="exchange-primary">Go to the marketplace</Link></Page>;
  return <Page title="Couldn’t confirm your email"><Failure>{result.error}</Failure>
    <Link to="/account" className="exchange-secondary">Go to your account</Link></Page>;
}

function EmailForm({ user }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState('');
  const request = useRequest();
  const confirmed = Boolean(user.email_verified);
  return <section aria-labelledby="account-email"><h2 id="account-email">Email</h2>
    <p>{user.email} <span className="auth-note">{confirmed ? '(confirmed)' : '(not confirmed)'}</span></p>
    {request.done && <p role="status">We sent a link to {sentTo}. {sentTo === user.email ? 'Open it to confirm your address.' : 'Your address changes when you open it.'}</p>}
    <Failure>{request.error}</Failure>
    <form onSubmit={async event => {
      event.preventDefault();
      const address = email.trim().toLowerCase() || user.email;
      if (await request.run(() => sendEmailLink(password, address))) { setSentTo(address); setPassword(''); setEmail(''); }
    }}>
      <Email label={confirmed ? 'New email' : 'New email (leave empty to confirm the current one)'} value={email} onChange={setEmail} required={confirmed} disabled={request.busy} />
      <Password label="Current password" name="current password" value={password} onChange={setPassword} autoComplete="current-password" disabled={request.busy} />
      <button type="submit" className="exchange-secondary" disabled={request.busy}>{request.busy ? 'Please wait…' : 'Send link'}</button>
    </form>
  </section>;
}

function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const request = useRequest();
  return <section aria-labelledby="account-password"><h2 id="account-password">Password</h2>
    {request.done && <p role="status">Password changed. Your other devices were signed out and your upload keys were removed.</p>}
    <Failure>{request.error}</Failure>
    <form onSubmit={async event => {
      event.preventDefault();
      const problem = problemWith(password, repeat);
      if (problem) { request.fail(problem); return; }
      if (await request.run(() => changePassword(current, password))) { setCurrent(''); setPassword(''); setRepeat(''); }
    }}>
      <Password label="Current password" name="current password" value={current} onChange={setCurrent} autoComplete="current-password" disabled={request.busy} />
      <Password label="New password" name="new password" value={password} onChange={setPassword} autoComplete="new-password" disabled={request.busy} />
      <Password label="Repeat new password" name="repeated password" value={repeat} onChange={setRepeat} autoComplete="new-password" disabled={request.busy} />
      <p className="auth-note">This signs out your other devices and removes your upload keys.</p>
      <button type="submit" className="exchange-secondary" disabled={request.busy}>{request.busy ? 'Please wait…' : 'Change password'}</button>
    </form>
  </section>;
}

function DownloadForm() {
  const [password, setPassword] = useState('');
  const request = useRequest();
  async function download() {
    const result = await exportAccount(password);
    if (!result.success) return result;
    const url = URL.createObjectURL(new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'eso-marketplace-account.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return result;
  }
  return <section aria-labelledby="account-download"><h2 id="account-download">Your data</h2>
    <p>Download your account details, characters, saved searches, builds and requests.</p>
    {request.done && <p role="status">Your download has started.</p>}
    <Failure>{request.error}</Failure>
    <form onSubmit={async event => { event.preventDefault(); if (await request.run(download)) setPassword(''); }}>
      <Password label="Current password" name="current password" value={password} onChange={setPassword} autoComplete="current-password" disabled={request.busy} />
      <button type="submit" className="exchange-secondary" disabled={request.busy}>{request.busy ? 'Please wait…' : 'Download'}</button>
    </form>
  </section>;
}

function DeleteForm() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const request = useRequest();
  return <section aria-labelledby="account-delete"><h2 id="account-delete">Delete account</h2>
    <p>This removes your account, characters, saved searches, builds and open requests. It can’t be undone.</p>
    <p className="auth-note">Orders other players took part in stay, without your name or notes. Trader listings you shared stay too; they aren’t linked to your account.</p>
    <Failure>{request.error}</Failure>
    <form onSubmit={event => {
      event.preventDefault();
      request.run(() => deleteAccount(password), async () => { navigate('/', { replace: true }); await refreshUser(); });
    }}>
      <Password label="Current password" name="current password" value={password} onChange={setPassword} autoComplete="current-password" disabled={request.busy} />
      <label className="auth-check"><input type="checkbox" checked={sure} onChange={event => setSure(event.target.checked)} disabled={request.busy} /> Delete my account for good</label>
      <button type="submit" className="exchange-secondary is-danger" disabled={request.busy || !sure}>{request.busy ? 'Please wait…' : 'Delete account'}</button>
    </form>
  </section>;
}

export function Account() {
  const { user, loading, unsure } = useAuth();
  const location = useLocation();
  if (!user) return <Page title="Account">{loading ? <p role="status">Loading…</p>
    : unsure ? <><p role="alert">Couldn’t check if you’re signed in. The site may be busy, or you may be offline.</p><CheckAgain className="exchange-primary" /></>
    : <><p>Sign in to change your email or password.</p><Link to="/login" state={{ from: location }} className="exchange-primary">Sign in</Link></>}</Page>;
  return <Page title={user.username} wide><EmailForm user={user} /><PasswordForm /><DownloadForm /><DeleteForm /></Page>;
}
