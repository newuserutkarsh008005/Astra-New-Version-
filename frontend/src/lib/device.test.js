import { describe, it, expect } from 'vitest';
import { pickTier, shouldLoadWorld, TIERS } from './device.js';

describe('pickTier', () => {
  it('uses the low tier on phones', () => {
    expect(pickTier({ width: 390, cores: 8, memory: 8 })).toBe(TIERS.low);
  });
  it('uses the low tier for touch tablets below 1024px', () => {
    expect(pickTier({ width: 820, coarsePointer: true, cores: 8, memory: 8 })).toBe(TIERS.low);
  });
  it('honours data saver regardless of size', () => {
    expect(pickTier({ width: 1440, cores: 16, memory: 16, saveData: true })).toBe(TIERS.low);
  });
  it('uses mid for weaker desktops', () => {
    expect(pickTier({ width: 1440, cores: 4, memory: 8 })).toBe(TIERS.mid);
    expect(pickTier({ width: 1024, cores: 8, memory: 8 })).toBe(TIERS.mid);
  });
  it('uses high for capable large screens', () => {
    expect(pickTier({ width: 1440, cores: 8, memory: 8 })).toBe(TIERS.high);
  });
  it('keeps particle budgets descending across tiers', () => {
    expect(TIERS.high.stars).toBeGreaterThan(TIERS.mid.stars);
    expect(TIERS.mid.stars).toBeGreaterThan(TIERS.low.stars);
  });
});

describe('shouldLoadWorld', () => {
  it('loads on a capable device', () => {
    expect(shouldLoadWorld({ webgl: true, effectiveType: '4g' })).toBe(true);
  });
  it('skips without WebGL, with reduced motion, or with Save-Data', () => {
    expect(shouldLoadWorld({ webgl: false })).toBe(false);
    expect(shouldLoadWorld({ webgl: true, reducedMotion: true })).toBe(false);
    expect(shouldLoadWorld({ webgl: true, saveData: true })).toBe(false);
  });
  it('skips on 2g-class connections only', () => {
    expect(shouldLoadWorld({ webgl: true, effectiveType: '2g' })).toBe(false);
    expect(shouldLoadWorld({ webgl: true, effectiveType: 'slow-2g' })).toBe(false);
    expect(shouldLoadWorld({ webgl: true, effectiveType: '3g' })).toBe(true);
  });
});
