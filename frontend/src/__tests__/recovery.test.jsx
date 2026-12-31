import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import RecoveryBoundary from '../components/RecoveryBoundary';

let broken;
function Fragile() {
  if (broken) throw new Error('secret detail');
  return <p>Working page</p>;
}
beforeEach(() => { broken = true; vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

function Site() {
  const location = useLocation();
  return <RecoveryBoundary resetKey={location.key} navigation={<nav><Link to="/other">Other page</Link></nav>}>
    <Routes><Route path="/" element={<Fragile />} /><Route path="/other" element={<p>Other works</p>} /></Routes>
  </RecoveryBoundary>;
}

it('keeps navigation when a page fails, and recovers by navigating', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><Site /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'This page didn’t load' })).toHaveFocus();
  expect(screen.getByRole('alert')).toBeVisible();
  expect(document.body).not.toHaveTextContent('secret detail');
  await user.click(screen.getByRole('link', { name: 'Other page' }));
  expect(screen.getByText('Other works')).toBeVisible();
});

it('tries again without reloading, and offers a reload', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><Site /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByRole('heading', { name: 'This page didn’t load' })).toBeVisible();
  broken = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('Working page')).toBeVisible();
});

it('replaces only a broken dialog, so typed text on the page survives', async () => {
  const user = userEvent.setup();
  function Page() {
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);
    return <><input aria-label="Notes" /><button onClick={() => setOpen(true)}>Open</button>
      {open && <RecoveryBoundary onClose={close}><Fragile /></RecoveryBoundary>}</>;
  }
  render(<Page />);
  await user.type(screen.getByLabelText('Notes'), 'keep me');
  await user.click(screen.getByRole('button', { name: 'Open' }));
  expect(screen.getByRole('alertdialog', { name: 'This didn’t load' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Notes')).toHaveValue('keep me');
  expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
  broken = false;
  await user.click(screen.getByRole('button', { name: 'Open' }));
  expect(screen.getByText('Working page')).toBeVisible();
});
