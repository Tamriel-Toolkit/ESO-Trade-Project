import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { clearAllListings, devDeleteUser, devUpdateUser, fetchDevUsers, registerUser } from '../../api/api';
import { useAuth } from '../../context/AuthContext';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import '@/styles/marketplace.css';

const EMPTY = { username: '', email: '', password: '', eso_handle: '' };

function AccountForm({ id, start, fields, save, onSubmit, onCancel }) {
  const [form, setForm] = useState(start);
  return <form id={id} className="dev-form" onSubmit={event => { event.preventDefault(); onSubmit(form); }}>
    {fields.map(([key, label, type = 'text']) => <label key={key} className="market-field"><span>{label}</span>
      <input className="market-input" type={type} value={form[key] || ''} required={key !== 'eso_handle'} onChange={event => setForm({ ...form, [key]: event.target.value })} /></label>)}
    <div><button type="submit" className="market-secondary">{save}</button> <button type="button" className="market-link" onClick={onCancel}>Cancel</button></div>
  </form>;
}

/** Test accounts on a developer's own PC. Not part of the built site. */
export default function DevAccountModal({ isOpen, onClose }) {
  const { user: current, devBypass, refreshUser } = useAuth();
  const [users, setUsers] = useState(null);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  const open = isOpen && !import.meta.env.PROD;
  const ref = useDialogFocus(open, onClose);
  const load = () => fetchDevUsers().then(result => setUsers(result?.users || []));
  useEffect(() => { if (open) { setNotice(''); load(); } }, [open]);
  if (!open) return null;

  async function run(request, done, message = '') {
    const result = await request;
    setNotice(result?.success ? message : result?.error || 'That didn’t work.');
    if (result?.success) await done?.();
  }
  const reload = id => async () => { setEditing(null); await load(); if (id === current?.id) refreshUser(); };
  const fields = [['username', 'Username'], ['email', 'Email', 'email'], ['eso_handle', 'ESO handle']];

  return <div className="market-overlay">
    <section className="market-dialog dev-dialog" role="dialog" aria-modal="true" aria-labelledby="dev-title" ref={ref} tabIndex={-1}>
      <div className="market-dialog-heading"><h2 id="dev-title">Developer accounts</h2>
        <button type="button" className="market-icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
      {notice && <p role="status">{notice}</p>}
      {!users ? <p role="status">Loading accounts…</p> : users.length ? <ul>{users.map(user => <li key={user.id}>
        {editing === user.id ? <AccountForm start={user} fields={fields} save="Save" onCancel={() => setEditing(null)}
          onSubmit={({ username, email, eso_handle, role }) => run(devUpdateUser(user.id, { username, email, eso_handle, role }), reload(user.id))} /> : <>
          <div><b>{user.username}</b>{user.id === current?.id && ' (signed in)'}
            <small>{[user.eso_handle, user.email, user.role, `${user.character_count || 0} characters`].filter(Boolean).join(', ')}</small></div>
          {user.id !== current?.id && <button type="button" className="market-link" onClick={() => run(devBypass(user.id), onClose)}>Sign in</button>}
          <button type="button" className="market-link" aria-label={`Edit account @${user.username}`} onClick={() => setEditing(user.id)}>Edit</button>
          <button type="button" className="market-link" aria-label={`Delete account @${user.username}`}
            onClick={() => window.confirm(`Delete @${user.username} and all their characters?`) && run(devDeleteUser(user.id), reload(user.id))}>Delete</button></>}
      </li>)}</ul> : <p>No accounts found.</p>}
      {editing === 'new' ? <AccountForm start={EMPTY} fields={[...fields.slice(0, 2), ['password', 'Password', 'password'], fields[2]]} save="Create account" onCancel={() => setEditing(null)}
        onSubmit={form => run(registerUser(form.username, form.email, form.password, form.eso_handle || `@${form.username}`), reload())} />
        : <div className="dev-actions"><button type="button" className="market-secondary" onClick={() => setEditing('new')}>New test account</button>
          <button type="button" className="market-link" onClick={() => window.confirm('Delete every listing and price on this PC’s database?') && run(clearAllListings(), null, 'Listings and prices deleted.')}>Delete all listings</button></div>}
    </section>
  </div>;
}
