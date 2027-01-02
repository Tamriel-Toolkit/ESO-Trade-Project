import { useEffect, useState } from 'react';
import { createUploadKey, fetchUploadKeys, removeUploadKey, replaceUploadKey } from '@/api/api';

const day = seconds => new Date(seconds * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** `plain` leaves out the heading where the page around it already has one. */
export default function UploadKeys({ plain = false }) {
  const [keys, setKeys] = useState(null);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetchUploadKeys().then(result => {
      if (!active) return;
      if (result.success) setKeys(result.keys);
      else setError(result.error);
    });
    return () => { active = false; };
  }, []);

  const run = async (request, question) => {
    if (question && !window.confirm(question)) return;
    setBusy(true);
    setError('');
    const result = await request();
    if (result.success) { setSecret(result.secret || ''); setCopied(false); }
    const list = await fetchUploadKeys();
    if (list.success) setKeys(list.keys);
    setError(result.success ? '' : result.error);
    setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(secret); setCopied(true); } catch { setError('Couldn’t copy. Select the key and copy it.'); }
  };

  return <section className={plain ? "upload-keys is-plain" : "upload-keys"} aria-label="Upload keys">
    {!plain && <h3>Upload keys</h3>}
    <p>The uploader needs a key to send what the addon saved. It can’t do anything else with your account.</p>
    {secret && <div className="upload-key-new">
      <label htmlFor="new-upload-key">New key. Copy it now, it won’t be shown again.</label>
      <div><input id="new-upload-key" readOnly value={secret} onFocus={event => event.target.select()} />
        <button type="button" className="market-secondary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
      <p>Set it as ESOTRADE_AUTH_TOKEN and restart the uploader.</p>
    </div>}
    {keys?.length > 0 && <ul>{keys.map(key => {
      const name = `key from ${day(key.created_at)}`;
      return <li key={key.id}>
        <span>Made {day(key.created_at)}<small>{key.expires_at * 1000 < Date.now() ? 'Expired' : `Expires ${day(key.expires_at)}`}, {key.last_used_at ? `last used ${day(key.last_used_at)}` : 'not used yet'}</small></span>
        <button type="button" className="market-link" disabled={busy} aria-label={`Replace ${name}`}
          onClick={() => run(() => replaceUploadKey(key.id), 'Replace this key? The old one stops working right away.')}>Replace</button>
        <button type="button" className="market-link" disabled={busy} aria-label={`Remove ${name}`}
          onClick={() => run(() => removeUploadKey(key.id), 'Remove this key? An uploader using it can’t send anything any more.')}>Remove</button>
      </li>;
    })}</ul>}
    {error && <p role="alert">{error}</p>}
    <button type="button" className="market-secondary" disabled={busy || !keys} onClick={() => run(createUploadKey)}>New key</button>
  </section>;
}
