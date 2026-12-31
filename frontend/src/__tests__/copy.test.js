// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { parseAst } from 'vite';
import { expect, it } from 'vitest';

// The wording rules are in docs/DESIGN_SYSTEM.md.
const BANNED = /\b(bount(y|ies)|rosters?|loadouts?|realms?|megaserver|kiosks?|journal|ledger|Tamriel|Merchant|adventurers?|wayshrine|hero|parsed|logged|native|observ(ed|ations?)|seamless(ly)?|effortless(ly)?|unlock|elevate|curated|successfully)\b|\p{Extended_Pictographic}/iu;
// The game's own wording for the Ornate trait.
const ALLOWED = /^Increases sell price to merchants/;
const NOT_SHOWN = new Set(['className', 'class', 'href', 'src', 'to', 'id', 'key', 'type', 'role', 'htmlFor']);
const src = new URL('../', import.meta.url);

function visibleText(code) {
  const found = [];
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.type === 'ImportDeclaration') return;
    if (node.type === 'JSXAttribute' && NOT_SHOWN.has(node.name.name)) return;
    const text = node.type === 'JSXText' || (node.type === 'Literal' && typeof node.value === 'string') ? node.value
      : node.type === 'TemplateElement' ? node.value.raw : '';
    // Single lowercase words in code are identifiers, not sentences.
    if (node.type === 'JSXText' || /[A-Z\s]|\p{Extended_Pictographic}/u.test(text)) found.push(text.replace(/\s+/g, ' ').trim());
    for (const key in node) if (key !== 'type') walk(node[key]);
  })(parseAst(code, { lang: 'jsx' }).body);
  return found.filter(Boolean);
}

const files = readdirSync(src, { recursive: true }).map(file => file.replaceAll('\\', '/'))
  .filter(file => /\.jsx?$/.test(file) && !/__tests__|components\/ui\/(accordion|native-select|carousel)/.test(file));

it('checks real files and catches a banned word', () => {
  expect(files.length).toBeGreaterThan(25);
  expect(visibleText('<p title="Your roster">Post a Bounty</p>').every(text => BANNED.test(text))).toBe(true);
});

it.each(files)('%s uses plain words', file => {
  const text = visibleText(readFileSync(new URL(file, src), 'utf8'));
  expect(text.filter(line => BANNED.test(line) && !ALLOWED.test(line))).toEqual([]);
});
