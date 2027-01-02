import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import KeepPlace from '../components/KeepPlace';

let grow, height, scrollTo;
const at = y => { window.scrollY = y; fireEvent.scroll(window); };
function Back() { const go = useNavigate(); return <button onClick={() => go(-1)}>Back</button>; }
const open = () => render(<MemoryRouter initialEntries={['/list']}><KeepPlace /><Back /><Routes>
  <Route path="/list" element={<><Link to="/item">Item</Link><Link to="/list?sort=price">Sort</Link></>} /><Route path="/item" element={<p>Item page</p>} /></Routes></MemoryRouter>);

beforeEach(() => {
  height = 5000;
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => height);
  scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation((_, y) => { window.scrollY = y; });
  vi.stubGlobal('ResizeObserver', class { constructor(go) { grow = () => act(() => go()); } observe() { grow(); } disconnect() { grow = () => {}; } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); window.scrollY = 0; });

it('opens a new page at its top, and goes back to where the list was once it is long enough', () => {
  open();
  at(1200);
  fireEvent.click(screen.getByText('Item'));
  expect(window.scrollY).toBe(0);
  height = 900;
  fireEvent.click(screen.getByText('Back'));
  expect(window.scrollY).toBe(900 - window.innerHeight);
  height = 5000;
  grow();
  expect(window.scrollY).toBe(1200);
  fireEvent.wheel(window);
  at(300);
  grow();
  expect(window.scrollY).toBe(300);
});

it('stays put when only the filters change, and stops when the person scrolls', () => {
  open();
  at(1200);
  fireEvent.click(screen.getByText('Sort'));
  expect(scrollTo).not.toHaveBeenCalled();
  at(1200);
  fireEvent.click(screen.getByText('Item'));
  height = 900;
  fireEvent.click(screen.getByText('Back'));
  fireEvent.wheel(window);
  height = 5000;
  grow();
  expect(window.scrollY).toBe(900 - window.innerHeight);
});
