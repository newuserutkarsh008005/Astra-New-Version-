import { describe, expect, it } from 'vitest';
import { housePolys, kundliHouses } from './kundli.js';

describe('kundliHouses', () => {
  it('numbers houses from the ascendant sign', () => {
    const h = kundliHouses('Leo', []);
    expect(h[0].sign).toBe(5);
    expect(h[7].sign).toBe(12);
    expect(h[8].sign).toBe(1);
  });
  it('places planets by whole-sign offset', () => {
    const h = kundliHouses('Leo', [{ name: 'Sun', sign: 'Leo' }, { name: 'Saturn', sign: 'Aries', retrograde: true }, { name: 'Moon', sign: 'Cancer' }]);
    expect(h[0].planets).toEqual([{ label: 'Su', retrograde: false }]);
    expect(h[8].planets).toEqual([{ label: 'Sa', retrograde: true }]);
    expect(h[11].planets[0].label).toBe('Mo');
  });
  it('returns null without a known ascendant', () => {
    expect(kundliHouses(undefined, [])).toBeNull();
  });
});

describe('housePolys', () => {
  it('puts house 1 at top centre and house 7 at bottom centre', () => {
    const p = housePolys(300);
    expect(p).toHaveLength(12);
    expect([p[0].cx, p[0].cy]).toEqual([150, 75]);
    expect([p[6].cx, p[6].cy]).toEqual([150, 225]);
    expect(p[3].cx).toBeLessThan(150);
  });
});
