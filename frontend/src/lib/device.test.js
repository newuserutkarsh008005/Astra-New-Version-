import { describe, it, expect } from 'vitest';
import { pickTier, TIERS } from './device.js';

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
