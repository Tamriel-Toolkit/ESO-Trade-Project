import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '@/components/ui/navbar';
import { useTitle } from '@/hooks/useTitle';
import { REASONS } from '@/components/ReportButton';
import { decideReport, fetchModeration, setSuspended } from '@/api/api';
import { useAuth } from '@/context/AuthContext';
import SignInFirst from '@/components/SignInFirst';
import NotFound from './NotFound';
import '@/styles/marketplace.css';
import '@/styles/requests-builds.css';

const ACTIONS = { keep: 'Kept', remove: 'Removed', suspend: 'Suspended', restore: 'Restored', 'add-moderator': 'Made moderator:', 'remove-moderator': 'No longer moderator:' };
const when = seconds => new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Reported({ item, busy, decide }) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const act = (action, suspend = false) => {
    const warning = suspend ? `Remove this ${item.kind} for good and suspend ${item.owner}?` : `Remove this ${item.kind} for good?`;
    if (action === 'keep' || window.confirm(warning)) decide({ kind: item.kind, id: item.id, action, suspend, note });
  };
  return <article className="request-card" aria-label={item.title}>
    <h3><Link to={`/${item.kind}s/${item.id}`}>{item.title}</Link></h3>
    <p>{item.kind === 'build' ? 'Build' : 'Request'} by {item.owner || 'a deleted account'}{item.suspended && ' (suspended)'}{item.name && `, shown as ${item.name}`}</p>
    {item.set_name && <p>{item.set_name}</p>}
    {item.text && <p className="request-note">{item.text}</p>}
    {item.link && <p>Link: {item.link}</p>}
    <ul className="report-list">{item.reports.map(report => <li key={report.reporter}>
      <strong>{REASONS[report.reason]}</strong>{report.details && `: ${report.details}`} <span>({report.reporter}, {when(report.created_at)})</span></li>)}</ul>
    <div className="report-form"><label htmlFor={noteId}>Note for the record (optional)</label>
      <input id={noteId} maxLength={500} value={note} onChange={event => setNote(event.target.value)} disabled={busy} /></div>
    <div className="request-actions">
      <button className="market-secondary" disabled={busy} onClick={() => act('keep')}>Keep</button>
      <button className="market-secondary" disabled={busy} onClick={() => act('remove')}>Remove</button>
      {item.owner && !item.suspended && <button className="market-secondary" disabled={busy} onClick={() => act('remove', true)}>Remove and suspend account</button>}
    </div>
  </article>;
}

export default function Moderation() {
  useTitle('Reports');
  const { user, loading, unsure } = useAuth();
  const allowed = user?.role === 'admin';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const load = useCallback(async () => {
    const result = await fetchModeration();
    if (result.success) { setData(result); setError(''); } else setError(result.error);
  }, []);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  async function change(request) {
    setBusy(true);
    const result = await request();
    await load();
    if (!result.success) setError(result.error);
    setBusy(false);
    return result.success;
  }
  if (unsure) return <div className="exchange-page"><Navbar /><main className="exchange-container market-desk"><SignInFirst heading="h1" /></main></div>;
  if (!loading && !allowed) return <NotFound />;
  return <div className="exchange-page"><Navbar /><main className="exchange-container market-desk moderation">
    <div className="list-heading"><h1>Reports</h1></div>
    {error && <p role="alert">{error} <button className="market-secondary" onClick={load}>Reload</button></p>}
    {!data ? !error && <p role="status">Loading…</p> : <>
      {data.items.length ? data.items.map(item => <Reported key={`${item.kind} ${item.id}`} item={item} busy={busy} decide={body => change(() => decideReport(body))} />)
        : <p>Nothing to review.</p>}
      <section aria-labelledby="suspended"><h2 id="suspended">Suspended accounts</h2>
        <p>A suspended account can’t sign in or send scans, and its builds and requests are hidden.</p>
        <ul className="report-list">{data.suspended.map(account => <li key={account.username}>{account.username} <span>since {when(account.suspended_at)}</span>{' '}
          <button className="market-link" disabled={busy} onClick={() => change(() => setSuspended(account.username, false))}>Restore {account.username}</button></li>)}</ul>
        <form className="report-form" onSubmit={async event => {
          event.preventDefault();
          if (window.confirm(`Suspend ${name.trim()}?`) && await change(() => setSuspended(name.trim(), true))) setName('');
        }}>
          <label htmlFor="suspend-name">Username</label>
          <input id="suspend-name" value={name} onChange={event => setName(event.target.value)} required maxLength={33} autoComplete="off" disabled={busy} />
          <div><button className="market-secondary" disabled={busy}>Suspend</button></div>
        </form></section>
      <section aria-labelledby="decisions"><h2 id="decisions">Past decisions</h2>
        {data.log.length ? <ul className="report-list">{data.log.map(entry => <li key={entry.id}>
          {ACTIONS[entry.action]} {entry.kind ? `${entry.kind} ${entry.content_id} by ${entry.username || 'a deleted account'}` : entry.username || 'a deleted account'}{entry.note && `: ${entry.note}`}{' '}
          <span>({entry.moderator ? `${entry.moderator}, ` : ''}{when(entry.created_at)})</span></li>)}</ul> : <p>None yet.</p>}</section>
    </>}
  </main></div>;
}
