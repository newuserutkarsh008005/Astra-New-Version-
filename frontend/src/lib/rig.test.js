import { describe, expect, it } from 'vitest';
import { CHAPTERS, LENGTHS, chapterAt, chapterBlend, chapterStarts, desktopKeyframes, ease, keyframeIndex, mobileKeyframes } from './rig.js';

describe('chapterStarts', () => {
  it('maps section tops crossing mid-viewport to global progress', () => {
    const s = chapterStarts(LENGTHS.desktop);
    expect(s).toHaveLength(CHAPTERS.length);
    expect(s[0]).toBe(0);
    expect(s[1]).toBeCloseTo((1.6 - 0.5) / 13.8);
    expect(s[4]).toBeCloseTo((6.4 - 0.5) / 13.8);
  });
  it('is strictly increasing and within 0..1 for both layouts', () => {
    for (const l of Object.values(LENGTHS)) {
      const s = chapterStarts(l);
      s.forEach((v, i) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); if (i) expect(v).toBeGreaterThan(s[i - 1]); });
    }
  });
});

describe('chapterAt', () => {
  const s = [0, 0.2, 0.4, 0.6, 0.8];
  it('returns the chapter whose start has been passed', () => {
    expect(chapterAt(0, s)).toBe(0);
    expect(chapterAt(0.19, s)).toBe(0);
    expect(chapterAt(0.2, s)).toBe(1);
    expect(chapterAt(0.79, s)).toBe(3);
    expect(chapterAt(1, s)).toBe(4);
  });
});

describe('keyframeIndex', () => {
  const ps = [0, 0.1, 0.5, 1];
  it('clamps outside the range', () => {
    expect(keyframeIndex(-1, ps)).toBe(0);
    expect(keyframeIndex(2, ps)).toBe(3);
  });
  it('lands exactly on keyframes and interpolates between them', () => {
    expect(keyframeIndex(0.1, ps)).toBeCloseTo(1);
    expect(keyframeIndex(0.3, ps)).toBeCloseTo(1.5);
    expect(keyframeIndex(0.75, ps)).toBeCloseTo(2.5);
  });
  it('tolerates duplicate keyframe positions', () => {
    expect(Number.isFinite(keyframeIndex(0.5, [0, 0.5, 0.5, 1]))).toBe(true);
  });
});

describe('keyframes', () => {
  it('have monotonic p values spanning 0..1 on both paths', () => {
    for (const make of [desktopKeyframes, mobileKeyframes]) {
      const k = make(chapterStarts(LENGTHS.desktop));
      expect(k[0][0]).toBe(0);
      expect(k.at(-1)[0]).toBe(1);
      k.forEach((f, i) => i && expect(f[0]).toBeGreaterThanOrEqual(k[i - 1][0]));
    }
  });
  it('mobile pulls the camera further from its subject', () => {
    const s = chapterStarts(LENGTHS.mobile);
    const d = desktopKeyframes(s), m = mobileKeyframes(s);
    const dist = ([, p, l]) => Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2]);
    d.forEach((f, i) => expect(dist(m[i])).toBeGreaterThan(dist(f)));
  });
});

describe('ease', () => {
  it('fixes the endpoints', () => { expect(ease(0)).toBe(0); expect(ease(1)).toBe(1); expect(ease(0.5)).toBe(0.5); });
});

describe('chapterBlend', () => {
  const s = chapterStarts(LENGTHS.desktop);
  it('holds each chapter at its start and ends on the last', () => {
    s.forEach((p, i) => expect(chapterBlend(p, s)).toBeCloseTo(i, 5));
    expect(chapterBlend(1, s)).toBe(CHAPTERS.length - 1);
  });
  it('holds early in a chapter and moves monotonically', () => {
    const a = s[1] + (s[2] - s[1]) * 0.3;
    expect(chapterBlend(a, s)).toBeCloseTo(1, 5);
    let prev = -1;
    for (let p = 0; p <= 1; p += 0.01) { const v = chapterBlend(p, s); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
  });
});
