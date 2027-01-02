import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import Backdrop, { useTint } from '../components/Backdrop';
import { SettingsProvider } from '../context/SettingsContext';
import { classColor } from '../lib/characters';
import { CLASSES } from '../lib/buildDraft';
import { EFFECTS, playEffect } from '../lib/classEffects';

const Page = ({ token }) => { useTint(token); return null; };
const tint = () => document.documentElement.style.getPropertyValue('--tint');
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('takes the color of what a page shows and gives it back afterwards', () => {
  const { rerender, unmount } = render(<Page token="" />);
  expect(tint()).toBe('');
  rerender(<Page token={classColor('Warden')} />);
  expect(tint()).toBe('var(--class-warden)');
  rerender(<Page token="quality-epic" />);
  expect(tint()).toBe('var(--quality-epic)');
  unmount();
  expect(tint()).toBe('');
});

it('has no color for classes it does not know', () => {
  expect(['All', undefined, 'constructor'].map(classColor)).toEqual(['', '', '']);
});

it('is hidden from screen readers and stands still when turned off', () => {
  const show = () => render(<SettingsProvider><Backdrop /></SettingsProvider>).container.firstChild;
  expect(show()).toHaveAttribute('aria-hidden', 'true');
  expect(show()).not.toHaveClass('is-still');
  localStorage.setItem('eso-setting-background-motion', 'off');
  expect(show()).toHaveClass('is-still');
});

it('plays a class effect only on that class’s pages, and never for people who want it still', () => {
  const effects = token => {
    cleanup();
    return render(<SettingsProvider><Backdrop /><Page token={token} /></SettingsProvider>).container.querySelectorAll('canvas').length;
  };
  expect(['class-warden', 'quality-epic', ''].map(effects)).toEqual([1, 0, 0]);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(effects('class-warden')).toBe(0);
  vi.unstubAllGlobals();
  localStorage.setItem('eso-setting-background-motion', 'off');
  expect(effects('class-warden')).toBe(0);
});

it('has an effect for every class, and stops drawing when told to', () => {
  expect(Object.keys(EFFECTS).sort()).toEqual(CLASSES.filter(name => name !== 'All').map(classColor).sort());
  const context = new Proxy({}, { get: (target, key) => target[key] ?? (key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : vi.fn()), set: (target, key, value) => { target[key] = value; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', draw => frames.push(draw));
  const stopped = vi.fn();
  vi.stubGlobal('cancelAnimationFrame', stopped);
  for (const name of Object.keys(EFFECTS)) {
    const stop = playEffect(document.createElement('canvas'), name);
    for (let time = 0; time < 6000; time += 50) frames.pop()(time);
    stop();
  }
  expect(stopped).toHaveBeenCalledTimes(7);
  vi.restoreAllMocks();
});
