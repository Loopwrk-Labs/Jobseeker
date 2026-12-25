import { describe, expect, it } from 'vitest';
import { parseSeen, road } from '../src/lib/offer';

describe('offer moment', () => {
  it('remembers only job ids', () => {
    expect(parseSeen('[3,7]')).toEqual([3, 7]);
    expect(parseSeen('["3",null,7]')).toEqual([7]);
    expect(parseSeen('oops')).toEqual([]);
    expect(parseSeen(null)).toEqual([]);
  });
  it('tells how long the road was', () => {
    const now = Date.parse('2026-12-25T12:00:00Z');
    expect(road('2026-12-02', now)).toBe('Od prijave do ponude 23 dana.');
    expect(road('2026-12-04', now)).toBe('Od prijave do ponude 21 dan.');
    expect(road('2026-12-25', now)).toBe('Prijava i ponuda istog dana.');
    expect(road(null, now)).toBeNull();
  });
});
