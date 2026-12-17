/**
 * Picks a rendering quality tier from device signals.
 * Pure so it can be unit tested; `readDeviceSignals` gathers the inputs in the browser.
 */
export const TIERS = {
  high: { name: 'high', stars: 6000, asteroids: 900, dpr: 2, nebulaOctaves: 5, pointer: true },
  mid: { name: 'mid', stars: 3200, asteroids: 450, dpr: 1.5, nebulaOctaves: 4, pointer: true },
  low: { name: 'low', stars: 1400, asteroids: 160, dpr: 1.25, nebulaOctaves: 3, pointer: false },
};

export function pickTier({ width, cores = 4, memory = 4, coarsePointer = false, saveData = false }) {
  if (saveData || width < 768 || coarsePointer && width < 1024) return TIERS.low;
  if (width < 1200 || cores <= 4 || memory <= 4) return TIERS.mid;
  return TIERS.high;
}

export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export function readDeviceSignals() {
  const mq = (q) => window.matchMedia(q).matches;
  return {
    width: window.innerWidth,
    cores: navigator.hardwareConcurrency,
    memory: navigator.deviceMemory,
    coarsePointer: mq('(pointer: coarse)'),
    saveData: Boolean(navigator.connection?.saveData),
    effectiveType: navigator.connection?.effectiveType || '',
    reducedMotion: mq('(prefers-reduced-motion: reduce)'),
  };
}

/**
 * Whether to download the 3D world at all. Visitors who asked for reduced motion,
 * enabled Save-Data, or are on a 2G-class connection keep the still composition.
 */
export function shouldLoadWorld({ webgl, reducedMotion = false, saveData = false, effectiveType = '' }) {
  if (!webgl || reducedMotion || saveData) return false;
  return !/(^|-)2g$/.test(effectiveType);
}
