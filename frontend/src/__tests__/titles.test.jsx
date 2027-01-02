import React from 'react';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { useTitle } from '../hooks/useTitle';

const Page = ({ name }) => { useTitle(name); return null; };

it('names the tab after the page and gives the site’s name back', () => {
  const { rerender, unmount } = render(<Page />);
  expect(document.title).toBe('ESO Marketplace');
  rerender(<Page name="Deadly Ring" />);
  expect(document.title).toBe('Deadly Ring | ESO Marketplace');
  unmount();
  expect(document.title).toBe('ESO Marketplace');
});

it('every page the site can open has a title', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const pages = [...new Set([...read('../App.jsx').matchAll(/\.\/pages\/(\w+)\.jsx/g)].map(match => match[1]))];
  expect(pages.length).toBeGreaterThan(15);
  expect(pages.filter(page => !read(`../pages/${page}.jsx`).includes('useTitle('))).toEqual([]);
});
