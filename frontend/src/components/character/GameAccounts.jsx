import { useCallback, useEffect, useState } from 'react';
import { changeGameAccount, fetchGameAccounts, restoreCharacter } from '@/api/api';

const people = count => `${count} ${count === 1 ? 'character' : 'characters'}`;
const SERVERS = { NA: 'North America', EU: 'Europe' };

/** ESO accounts the uploader found, around the character list. `setup` shows when there is nothing to list or confirm. When the list itself has `failed`, that is the only error shown. Nothing from one appears on the site until its owner adds it here. */
export function GameAccounts({ version, onChange, failed, setup, children }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await fetchGameAccounts();
    if (result.success) setData(result);
    else setError(result.error);
  }, []);
  useEffect(() => { load(); }, [load, version]);

  const run = async (request, question) => {
    if (question && !window.confirm(question)) return;
    setBusy(true);
    setError('');
    const result = await request();
    if (result.success) onChange();
    else setError(result.error);
    setBusy(false);
  };
  if (!data) return <>{error && !failed && <p role="alert" className="game-account-error">{error}</p>}{setup || children}</>;
  const waiting = data.accounts.some(account => account.status === 'waiting');
  const linked = data.accounts.filter(account => account.status === 'linked');
  const name = account => `${account.account_name} (${SERVERS[account.server]})`;
  const connect = account => run(() => changeGameAccount(account.id, 'connect'));
  const list = (title, items) => items.length > 0 && <section className="game-accounts" aria-label={title}><h2>{title}</h2><ul>{items}</ul></section>;
  const button = (label, about, onClick) => <button type="button" className="market-link" disabled={busy} aria-label={`${label} ${about}`} onClick={onClick}>{label}</button>;

  return <>
    {error && <p role="alert" className="game-account-error">{error}</p>}
    {data.accounts.filter(account => account.status === 'waiting').map(account => <section key={account.id} className="game-account-new" aria-label={`New ESO account ${account.account_name}`}>
      <h2>Is {account.account_name} your ESO account?</h2>
      <p>Your uploader found {people(account.characters.length)} on {SERVERS[account.server]}: {account.characters.join(', ')}.</p>
      {account.existing.length > 0 && <p>{account.existing.join(', ')} {account.existing.length === 1 ? 'is' : 'are'} already here and will be kept.</p>}
      {!linked.length && data.eso_handle && data.eso_handle.toLowerCase() !== account.account_name.toLowerCase()
        && <p>Your ESO name on this site will change from {data.eso_handle} to {account.account_name}.</p>}
      <div><button type="button" className="market-secondary" disabled={busy} onClick={() => connect(account)}>Yes, add {people(account.characters.length)}</button>
        {button('Not mine', account.account_name, () => run(() => changeGameAccount(account.id, 'ignore')))}</div>
    </section>)}
    {setup ? !waiting && setup : children}
    {list('ESO accounts', data.accounts.filter(account => account.status !== 'waiting').map(account => <li key={account.id}>
      <span>{name(account)}<small>{account.status === 'linked' ? `Character list from ${new Date(account.roster_at * 1000).toLocaleDateString()}` : 'Not connected'}</small></span>
      {account.status === 'linked'
        ? button('Disconnect', name(account), () => run(() => changeGameAccount(account.id, 'ignore'), `Disconnect ${name(account)}? Its characters, gear and research are removed from the site.`))
        : button('Connect', name(account), () => connect(account))}
    </li>))}
    {list('Removed characters', data.removed.map(character => <li key={character.id}><span>{character.name}</span>
      {button('Put back', character.name, () => run(() => restoreCharacter(character.id)))}</li>))}
  </>;
}
