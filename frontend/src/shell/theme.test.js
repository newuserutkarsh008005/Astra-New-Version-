import { describe, it, expect } from 'vitest';
import { resolveTheme, nextTheme } from './theme.js';

describe('theme', () => {
  it('uses a valid stored choice over the system preference', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
  it('falls back to the system preference for missing or invalid values', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme('neon', false)).toBe('light');
  });
  it('toggles between the two themes', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
  });
});
