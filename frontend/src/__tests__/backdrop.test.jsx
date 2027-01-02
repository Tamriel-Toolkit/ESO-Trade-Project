import React from 'react';
import { beforeEach, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import Backdrop, { useTint } from '../components/Backdrop';
import { SettingsProvider } from '../context/SettingsContext';
import { classColor } from '../lib/characters';

const Page = ({ token }) => { useTint(token); return null; };
const tint = () => document.documentElement.style.getPropertyValue('--tint');
beforeEach(() => localStorage.clear());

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
