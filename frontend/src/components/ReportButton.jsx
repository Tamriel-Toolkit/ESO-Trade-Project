import { useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { sendReport } from '@/api/api';

export const REASONS = { spam: 'Spam', scam: 'Scam', offensive: 'Offensive', copied: 'Copied from someone else', other: 'Something else' };

/** Reports someone else's build or request. */
export function ReportButton({ kind, id, signedIn }) {
  const location = useLocation();
  const field = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [state, setState] = useState({});
  if (!signedIn) return <Link to="/login" state={{ from: location }} className="market-link">Sign in to report</Link>;
  if (state.sent) return <p role="status" className="report-sent">Report sent. Thank you.</p>;
  if (!open) return <button type="button" className="market-link" onClick={() => setOpen(true)}>Report</button>;
  return <form className="report-form" aria-label="Report" onSubmit={async event => {
    event.preventDefault();
    setState({ busy: true });
    const result = await sendReport({ kind, id, reason, details });
    setState(result.success ? { sent: true } : { error: result.error });
  }}>
    <label htmlFor={`${field}-reason`}>What’s wrong?</label>
    <select id={`${field}-reason`} value={reason} onChange={event => setReason(event.target.value)} required autoFocus disabled={state.busy}>
      <option value="">Choose a reason</option>
      {Object.entries(REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
    <label htmlFor={`${field}-details`}>Details (optional)</label>
    <textarea id={`${field}-details`} rows={3} maxLength={500} value={details} onChange={event => setDetails(event.target.value)} disabled={state.busy} />
    {state.error && <p role="alert">{state.error}</p>}
    <div><button type="submit" className="market-secondary" disabled={state.busy}>{state.busy ? 'Sending…' : 'Send report'}</button>
      <button type="button" className="market-link" onClick={() => setOpen(false)} disabled={state.busy}>Cancel</button></div>
  </form>;
}
