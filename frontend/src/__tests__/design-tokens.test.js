// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');
const token = name => css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`, 'i'))?.[1];
const luminance = hex => {
  const values = hex.match(/[0-9a-f]{2}/gi).map(v => parseInt(v, 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
};
const contrast = (a, b) => {
  const values = [luminance(token(a)), luminance(token(b))].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
};

const SURFACES = ['background', 'card', 'recess', 'secondary', 'surface-elevated'];
const FOREGROUNDS = [
  'foreground',
  'muted-foreground',
  'primary',
  'primary-hover',
  'destructive',
  'status-success',
  'status-warning',
  'status-info',
  'quality-normal',
  'quality-fine',
  'quality-superior',
  'quality-epic',
  'quality-legendary',
];

describe('color tokens (#104)', () => {
  it.each(SURFACES)('keeps body, metadata, gold, status, and ESO quality text readable on %s', background => {
    for (const foreground of FOREGROUNDS) {
      expect(contrast(foreground, background), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps primary-button text and essential input/focus boundaries distinct', () => {
    expect(contrast('primary-foreground', 'primary')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('primary-foreground', 'primary-hover')).toBeGreaterThanOrEqual(4.5);
    for (const background of ['background', 'card', 'recess', 'secondary']) {
      expect(contrast('input', background)).toBeGreaterThanOrEqual(3);
      expect(contrast('ring', background)).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps text readable where the light and both layers of haze meet, in every color', () => {
    const rgb = name => token(name).slice(1).match(/../g).map(part => parseInt(part, 16));
    const mix = (over, under, amount) => under.map((value, index) => value + (over[index] - value) * amount);
    const light = values => values.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, index) => sum + v * [.2126, .7152, .0722][index], 0);
    const amount = name => parseFloat(css.match(new RegExp(`--${name}: ([.\\d]+)`))[1]);
    const tints = [...css.matchAll(/--((?:class|quality)-[a-z]+): #/g)].map(match => match[1]).filter(name => name !== 'quality-normal').concat('primary');
    expect(tints).toHaveLength(12);
    for (const tint of tints) {
      let surface = mix(rgb('surface-elevated'), rgb('background'), .45);
      for (const strength of [amount('light') / 100, amount('haze-near'), amount('haze-far')]) surface = mix(rgb(tint), surface, strength);
      for (const text of ['foreground', 'muted-foreground', 'primary', 'destructive', 'status-success']) {
        expect((light(rgb(text)) + .05) / (light(surface) + .05), `${text} on ${tint} haze`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('exposes control-height, spacing, ESO quality, status, and alliance tokens in tokens.css and @theme inline', () => {
    for (const scaleToken of ['control-xs', 'control-sm', 'control-md', 'control-lg', 'space-1', 'space-2', 'space-3', 'space-4', 'space-6', 'space-8']) {
      expect(css).toContain(`--${scaleToken}:`);
    }
    for (const themeColor of [
      'color-quality-normal',
      'color-quality-fine',
      'color-quality-superior',
      'color-quality-epic',
      'color-quality-legendary',
      'color-status-success',
      'color-status-warning',
      'color-status-info',
      'color-alliance-ad',
      'color-alliance-ep',
      'color-alliance-dc',
      'color-surface-elevated',
      'color-border-accent',
      'color-border-subtle',
    ]) {
      expect(css).toContain(`--${themeColor}:`);
    }
  });

  it('enforces zero raw hex color literals across shared stylesheets and core UI primitives', () => {
    const styleFiles = ['../index.css', '../styles/exchange.css', '../styles/home.css', '../styles/marketplace.css', '../styles/requests-builds.css', '../styles/characters.css', '../styles/motion.css', '../styles/backdrop.css'];
    for (const relPath of styleFiles) {
      const content = readFileSync(new URL(relPath, import.meta.url), 'utf8');
      expect(content.match(/#[0-9a-fA-F]{3,8}\b/g), `raw hex in ${relPath}`).toBeNull();
    }

    const uiDir = new URL('../components/ui/', import.meta.url);
    for (const file of readdirSync(uiDir)) {
      if (!file.endsWith('.jsx')) continue;
      const content = readFileSync(new URL(file, uiDir), 'utf8');
      expect(content.match(/#[0-9a-fA-F]{3,8}\b/g), `raw hex in components/ui/${file}`).toBeNull();
    }
  });

  it('serves its fonts itself and keeps reduced-motion and focus styles', () => {
    const globalStyles = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    expect(css + globalStyles).not.toMatch(/https?:/);
    expect(globalStyles).toMatch(/prefers-reduced-motion: reduce\) {\s+\*, \*::before, \*::after \{ animation-duration: \.01ms !important; animation-delay: 0s !important;/);
    // Only the background moves by itself. Everything else answers an action.
    expect(readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8')).not.toContain('infinite');
    expect(globalStyles).toContain(':focus-visible');
  });
});

