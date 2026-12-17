/**
 * Pure scroll-rig maths: chapter geometry, keyframe lookup and the two camera paths.
 * Kept free of React and the DOM so it can be unit tested.
 */
export const CHAPTERS = [
  { id: 'creation', n: '01', title: 'The Creation' },
  { id: 'light', n: '02', title: 'First Light' },
  { id: 'order', n: '03', title: 'The Celestial Order' },
  { id: 'collide', n: '04', title: 'Encounters' },
  { id: 'human', n: '05', title: 'The Human Connection' },
  { id: 'kin', n: '06', title: 'Kinship' },
  { id: 'guides', n: '07', title: 'The Guides' },
  { id: 'cycle', n: '08', title: 'Cycles' },
  { id: 'change', n: '09', title: 'Change' },
  { id: 'journey', n: '10', title: 'Your Journey' },
];

/** Section lengths in viewport heights. Desktop totals 14.8, mobile 18.2. */
export const LENGTHS = {
  desktop: [1.6, 1.3, 2.2, 1.3, 1.6, 1.3, 1.6, 1.3, 1.3, 1.3],
  mobile: [2, 1.6, 2.6, 1.6, 2, 1.6, 2, 1.6, 1.6, 1.6],
};

/**
 * Global scroll progress (0..1) at which each chapter becomes active:
 * the moment its section's top edge crosses the middle of the viewport.
 */
export function chapterStarts(lengths) {
  const scrollable = lengths.reduce((a, b) => a + b, 0) - 1;
  let top = 0;
  return lengths.map((len) => {
    const p = Math.min(1, Math.max(0, (top - 0.5) / scrollable));
    top += len;
    return p;
  });
}

/** Index of the chapter active at progress p. */
export function chapterAt(p, starts) {
  let i = 0;
  while (i + 1 < starts.length && p >= starts[i + 1]) i++;
  return i;
}

/**
 * Fractional keyframe index for progress p, linear between keyframe p values.
 * CatmullRomCurve3.getPoint(t) spaces t evenly by point index, so the result
 * divided by (count - 1) lands each keyframe exactly on its scroll position.
 */
export function keyframeIndex(p, ps) {
  if (p <= ps[0]) return 0;
  const last = ps.length - 1;
  if (p >= ps[last]) return last;
  let i = 0;
  while (p > ps[i + 1]) i++;
  const span = ps[i + 1] - ps[i];
  return i + (span > 0 ? (p - ps[i]) / span : 0);
}

/** Smooth step easing so the camera settles into each keyframe. */
export const ease = (x) => x * x * (3 - 2 * x);

/** Keyframes for a chapter-start table: [p, position, lookAt]. Positions in world units. */
function baseKeyframes(starts) {
  // Camera beats land on the chapters that carry a 3D subject.
  const [c2, c3, c4, c5] = [2, 4, 6, 9].map((i) => starts[i]);
  const mid = (a, b) => a + (b - a) / 2;
  // V3: one luminous locus at the origin (the Source) that each chapter re-reads.
  return [
    [0, [0, 2, 80], [0, 0, 0]],
    [c2 * 0.6, [0, 3, 40], [0, 0, 0]],
    // Optional 4th entry: a desktop-only look offset that pushes the subject away from the copy.
    [c2, [-4, 7, 28], [0, 0, 0], [6, 0, 0]],
    [mid(c2, c3), [16, 11, 18], [0, 0, 0], [5, 0, 0]],
    [c3, [2, -7, 32], [0, -1, 0], [7, 0, 0]],
    [mid(c3, c4), [-8, -3, 30], [0, 0, 0], [6, 0, 0]],
    [c4, [-15, 4, 22], [0, 2, 0], [-7, 0, 0]],
    [mid(c4, c5), [-6, 4, 20], [0, 1, 0], [-4, 0, 0]],
    [c5, [0, 3, 18], [0, 2, 0]],
    [1, [0, 1.5, 11], [0, 2.5, 0]],
  ];
}

/** Desktop path: wide frames, subjects set beside the copy. */
export function desktopKeyframes(starts) {
  return baseKeyframes(starts).map(([p, pos, look, off = [0, 0, 0]]) => [p, pos, look.map((v, i) => v + off[i])]);
}

/** Mobile path: same beats, pulled back along each sightline, lifted and aimed low, so subjects fit a tall frame. */
export function mobileKeyframes(starts) {
  return baseKeyframes(starts).map(([p, pos, look]) => [
    p,
    pos.map((v, i) => look[i] + (v - look[i]) * 1.4 + (i === 1 ? 1.5 : 0)),
    // Aim below the subject so it sits in the upper frame, clear of the copy at the bottom.
    [look[0], look[1] - 4, look[2]],
  ]);
}

/**
 * Continuous chapter value (0..CHAPTERS-1) for the background. Each chapter holds
 * its own sky for the first 55% of its span, then dissolves into the next one.
 */
export function chapterBlend(p, starts) {
  const raw = keyframeIndex(p, starts);
  const i = Math.floor(raw);
  const f = Math.min(1, Math.max(0, (raw - i - 0.55) / 0.45));
  return i + ease(f);
}
