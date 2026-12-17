import { describe, it, expect } from 'vitest';
import { formatDeg, planetRow } from './positions.js';

describe('positions', () => {
  it('formats degrees and minutes', () => {
    expect(formatDeg(12.5)).toBe('12°30′');
    expect(formatDeg(3.999)).toBe('4°00′');
  });
  it('accepts server field names', () => {
    expect(planetRow({ name: 'Sun', sign: 'Leo', degreeInSign: 1.25, nakshatra: 'Magha', pada: 1, house: 5, retrograde: false }))
      .toEqual({ body: 'Sun', sign: 'Leo', degree: '1°15′', nakshatra: 'Magha 1', house: 5, retrograde: false });
  });
  it('accepts documented field names', () => {
    const r = planetRow({ body: 'Moon', sign: 'Aries', signDegree: 0 });
    expect(r.body).toBe('Moon');
    expect(r.degree).toBe('0°00′');
    expect(r.house).toBeNull();
  });
});
