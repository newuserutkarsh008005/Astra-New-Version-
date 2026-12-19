import { useCallback, useEffect, useRef, useState } from 'react';

/*
 * Soft Om chanting on loop (public/audio/om.mp3), played through Web Audio so it can
 * fade in gently. It tries to start as soon as the landing opens; if the browser blocks
 * autoplay, it starts on the first click / key / touch (browsers allow nothing earlier).
 */
const KEY = 'astra.sound';
const SRC = '/audio/om.mp3';
const PEAK = 0.35; // background level

function buildPad(ctx) {
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  const oscs = []; // looping source(s), stopped on cleanup
  fetch(SRC)
    .then((r) => r.arrayBuffer())
    .then((data) => ctx.decodeAudioData(data))
    .then((buffer) => {
      if (ctx.state === 'closed') return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(master);
      src.start();
      oscs.push(src);
    })
    .catch(() => {});
  return { master, oscs, timer: 0 };
}

export default function useAmbientSound(disabled = false) {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
  });
  const [unlocked, setUnlocked] = useState(false); // audio actually running
  const ref = useRef(null); // { ctx, master, oscs, timer }
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const ensure = useCallback(() => {
    if (ref.current || disabled) return ref.current;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    ref.current = { ctx, ...buildPad(ctx) };
    return ref.current;
  }, [disabled]);

  const fadeTo = useCallback((v, secs) => {
    const a = ref.current;
    if (!a) return;
    const t = a.ctx.currentTime;
    a.master.gain.cancelScheduledValues(t);
    a.master.gain.setValueAtTime(a.master.gain.value, t);
    a.master.gain.linearRampToValueAtTime(v, t + secs);
  }, []);

  // Fade in gently and stay at the background level.
  const swell = useCallback(() => fadeTo(PEAK, 3), [fadeTo]);

  const start = useCallback(() => {
    const a = ensure();
    if (!a) return;
    const go = () => { setUnlocked(true); swell(); };
    if (a.ctx.state === 'running') go();
    else a.ctx.resume().then(go).catch(() => {});
  }, [ensure, swell]);

  useEffect(() => {
    if (disabled) return undefined;
    const unlock = (e) => {
      if (!enabledRef.current || e.target?.closest?.('.chrome__sound')) return;
      if (!ref.current || ref.current.ctx.state !== 'running') start();
    };
    const gestures = ['pointerdown', 'keydown', 'touchstart'];
    gestures.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    // Try to start immediately; succeeds only where the browser allows autoplay.
    if (enabledRef.current) start();
    return () => {
      gestures.forEach((e) => window.removeEventListener(e, unlock));
      const a = ref.current;
      ref.current = null;
      if (a) {
        clearInterval(a.timer);
        a.oscs.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } });
        a.ctx.close();
      }
    };
  }, [disabled, start]);

  const toggle = useCallback(() => {
    // Not yet audible (blocked or previously muted): this click turns it on.
    const next = !(enabled && unlocked);
    try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
    setEnabled(next);
    enabledRef.current = next;
    if (next) start();
    else fadeTo(0, 0.4);
  }, [enabled, unlocked, start, fadeTo]);

  return { enabled: enabled && unlocked, toggle, available: !disabled };
}
