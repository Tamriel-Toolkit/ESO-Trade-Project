import React, { useState } from 'react';
import { expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import KeepFocus from '../components/KeepFocus';

const press = async name => { const button = screen.getByRole('button', { name }); button.focus(); await act(async () => { fireEvent.click(button); }); };

function Pieces() {
  const [pieces, setPieces] = useState(['Hat', 'Ring', 'Boots']);
  return <main><ul>{pieces.map(piece => <li key={piece}><input type="checkbox" aria-label={`Bought ${piece}`} /><button onClick={() => setPieces(pieces.filter(other => other !== piece))}>Leave out {piece}</button></li>)}</ul>
    <button onClick={() => setPieces(['Hat', 'Ring', 'Boots'])}>Put all back</button></main>;
}

it('moves to what now sits in the same place, and out of the list when it is empty', async () => {
  render(<MemoryRouter><KeepFocus /><Pieces /></MemoryRouter>);
  await press('Leave out Hat');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Leave out Ring' })).toHaveFocus());
  await press('Leave out Boots');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Leave out Ring' })).toHaveFocus());
  await press('Leave out Ring');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Put all back' })).toHaveFocus());
});

it('leaves mouse and touch alone', async () => {
  render(<MemoryRouter><KeepFocus /><Pieces /></MemoryRouter>);
  const button = screen.getByRole('button', { name: 'Leave out Hat' });
  button.focus();
  await act(async () => { fireEvent.click(button, { detail: 1 }); });
  expect(document.body).toHaveFocus();
});

it('goes back to a button that was only switched off for a moment', async () => {
  let finish;
  function Save() {
    const [busy, setBusy] = useState(false);
    return <button disabled={busy} onClick={() => { setBusy(true); finish = () => setBusy(false); }}>Save</button>;
  }
  render(<MemoryRouter><KeepFocus /><Save /></MemoryRouter>);
  await press('Save');
  // Browsers drop the focus of a disabled button; jsdom doesn't.
  screen.getByRole('button').blur();
  await act(async () => finish());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus());
});

it('starts a new page at its title, unless the page puts the cursor in a field', async () => {
  const page = (title, field) => <main><nav><Link to="/field">Field</Link><Link to="/plain">Plain</Link></nav><h1>{title}</h1>{field}</main>;
  render(<MemoryRouter initialEntries={['/']}><KeepFocus /><Routes><Route path="/" element={<div>{page('Start')}</div>} />
    <Route path="/plain" element={<section>{page('Plain page')}</section>} /><Route path="/field" element={page('Field page', <input aria-label="Name" ref={node => node?.focus()} />)} /></Routes></MemoryRouter>);
  expect(document.body).toHaveFocus();
  const plain = screen.getByRole('link', { name: 'Plain' });
  plain.focus();
  fireEvent.click(plain);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Plain page' })).toHaveFocus());
  fireEvent.click(screen.getByRole('link', { name: 'Field' }));
  await screen.findByRole('heading', { name: 'Field page' });
  await new Promise(resolve => setTimeout(resolve));
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
});
