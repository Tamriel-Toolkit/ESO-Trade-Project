import React, { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useArtFlight, watchPressedArt } from '../lib/artFlight';

const Art = ({ picture, opened }) => <span className="market-art" data-testid={opened ? 'large' : undefined}><img ref={useArtFlight(opened, true)} src={picture} alt="" /></span>;
function Page({ opens = '/bow.png' }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(false);
  return <>{!left && <ul><li><Art picture="/bow.png" /><button onClick={() => setOpen(true)}>Bow</button></li></ul>}
    {open && <><Art picture={opens} opened /><button onClick={() => setOpen(false)}>Close</button><button onClick={() => { setOpen(false); setLeft(true); }}>Leave</button></>}</>;
}

let land, stop, now;
const large = () => document.querySelector('[data-testid=large]:not(.is-flying)');
const flying = () => document.querySelectorAll('.is-flying').length;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 10, bottom: 50, left: 10, width: 40, height: 40 });
  Element.prototype.animate = vi.fn(() => ({ finished: new Promise(resolve => { land = () => act(async () => resolve()); }) }));
  stop = watchPressedArt();
});
afterEach(() => { stop(); delete Element.prototype.animate; vi.restoreAllMocks(); vi.unstubAllGlobals(); document.querySelectorAll('.is-flying').forEach(copy => copy.remove()); });

it('moves the pressed art to where it opens, and back when it closes', async () => {
  render(<Page />);
  await userEvent.click(screen.getByText('Bow'));
  expect(flying()).toBe(1);
  expect(large().style.visibility).toBe('hidden');
  await land();
  expect(flying()).toBe(0);
  expect(large().style.visibility).toBe('');
  now += 1000;
  await userEvent.click(screen.getByText('Close'));
  expect(flying()).toBe(1);
  await land();
  expect(flying()).toBe(0);
  expect(document.querySelector('li .market-art').style.visibility).toBe('');
});

it('does not go back to a list that is gone', async () => {
  render(<Page />);
  await userEvent.click(screen.getByText('Bow'));
  await land();
  now += 1000;
  await userEvent.click(screen.getByText('Leave'));
  expect(flying()).toBe(0);
});

it('stays still for another item, and for people who asked for less motion', async () => {
  const { unmount } = render(<Page opens="/axe.png" />);
  await userEvent.click(screen.getByText('Bow'));
  expect(flying()).toBe(0);
  unmount();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<Page />);
  await userEvent.click(screen.getByText('Bow'));
  expect(flying()).toBe(0);
});
