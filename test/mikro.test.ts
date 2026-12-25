import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isLive, liveText, doneText } from '../src/lib/agentLive';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const js = read('public/mikro.js'), css = read('public/style.css'), icons = read('src/views/icon.tsx');

describe('moving icons', () => {
  const moving = [...icons.match(/type MovingIcon = ([^;]+);/)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  it('every icon that can move has a moving version', () => {
    expect(moving.length).toBeGreaterThan(5);
    for (const n of moving) expect(js, n).toMatch(new RegExp(`\\n    ${n}: \\[`));
  });
  it('every keyframe the script names exists', () => {
    const used = new Set([...js.matchAll(/\ba\('(\w+)'/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(15);
    for (const k of used) expect(css, k).toContain(`@keyframes mi-${k}{`);
  });
});

describe('agent is working', () => {
  const now = Date.parse('2026-12-25T07:40:00Z');
  it('only while platforms are being checked', () => {
    expect(isLive('2026-12-25 07:31:00', now)).toBe(true);
    expect(isLive('2026-12-25 07:10:00', now)).toBe(false);
    expect(isLive(null, now)).toBe(false);
  });
  it('counts read well', () => {
    expect(liveText(1)).toBe('Agent radi, proverena 1 platforma');
    expect(liveText(3)).toBe('Agent radi, proverene 3 platforme');
    expect(liveText(12)).toBe('Agent radi, provereno 12 platformi');
    expect(doneText(21)).toBe('Agent je završio, 21 nov oglas');
    expect(doneText(5)).toBe('Agent je završio, 5 novih oglasa');
  });
});
