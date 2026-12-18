import { useEffect, useRef } from 'react';
import { chapterBlend } from '../lib/rig.js';
import { scroll } from '../lib/scroll.js';
import DeepSpace from './DeepSpace.jsx';
import NebulaSky from './NebulaSky.jsx';
import './PhotoSky.css';

const MOBILE = typeof window !== 'undefined' && window.innerWidth < 768;
// Phones get 720–900px copies: big photos decode slowly and eat GPU memory there.
const phone = (src) => (MOBILE ? `/m/${src.split('/').pop().replace('.webp', '.jpg')}` : src);

// Real photographs, one per chapter (credits in the closing chapter).
const PHOTOS = [
  { src: '/photos/sun.webp', kind: 'sun' },
  { src: '/space/sm/tarantula.jpg', kind: 'cover' },
  { src: '/photos/pillars.jpg', kind: 'cover' },
  { src: '/space/sm/quintet.jpg', kind: 'cover' },
  { src: '/photos/saturn.jpg', kind: 'cover' },
  { src: '/space/sm/rhooph.jpg', kind: 'cover' },
  { src: '/photos/moon.jpg', kind: 'moon' },
  { src: '/space/sm/wr124.jpg', kind: 'cover' },
  { src: '/space/sm/cartwheel.jpg', kind: 'cover' },
  { src: '/photos/galaxy.jpg', kind: 'cover' },
];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Full-bleed photo backdrop that is flown through with scroll, like a camera moving between scenes. Chapter 0 is a sunrise. */
export default function PhotoSky({ starts, reducedMotion }) {
  const refs = useRef([]);

  useEffect(() => {
    let raf;
    let c = 0;
    let rise = reducedMotion ? 1 : 0.1;
    let first = true;
    let lastP = -1;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const p = scroll.progress;
      if (!first && p === lastP && Math.abs(c - chapterBlend(p, starts)) < 0.0005 && (reducedMotion || Math.abs(rise - clamp(0.1 + (p / (starts[1] * 0.55)) * 0.9, 0, 1)) < 0.0005)) return;
      lastP = p;
      const target = chapterBlend(p, starts);
      const r = reducedMotion ? 1 : clamp(0.1 + (p / (starts[1] * 0.55)) * 0.9, 0, 1);
      const k = first || reducedMotion ? 1 : 0.12;
      c += (target - c) * k;
      rise += (r - rise) * k;
      first = false;
      refs.current.forEach((el, i) => {
        if (!el) return;
        // Camera fly-through: d < 0 the scene is ahead and grows out of the
        // distance; d > 0 the camera passes through it and it swells away.
        const d = clamp(c - i, -1, 1);
        const w = d < 0 ? clamp(1 + d * 1.4, 0, 1) : clamp(1 - d * 1.25, 0, 1);
        const vis = w > 0.001;
        const prev = el._v;
        if (!vis && prev === false) return; // hidden and already parked: no style writes
        el._v = vis;
        el.style.opacity = w.toFixed(3);
        el.style.visibility = vis ? 'visible' : 'hidden';
        if (!vis) return;
        if (!reducedMotion) {
          const ease = d < 0 ? -((-d) ** 1.6) : d ** 1.6;
          const scale = d < 0 ? 1 + ease * 0.45 : 1 + ease * 1.6;
          const y = d < 0 ? -ease * 6 : -ease * 4;
          el.style.transform = `translate3d(0, ${y.toFixed(2)}vh, 0) scale(${scale.toFixed(4)})`;
        }
        if (i === 0) {
          const e = 1 - (1 - rise) ** 3;
          el.style.setProperty('--rise', e.toFixed(3));
        } else if (!reducedMotion) {
          // Slow push-in while the chapter is on screen.
          el.style.setProperty('--zoom', (1.04 + (c - i + 1) * 0.04).toFixed(4));
        }
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [starts, reducedMotion]);

  return (
    <div className="photosky">
      {!MOBILE && <NebulaSky reducedMotion={reducedMotion} />}
      <DeepSpace reducedMotion={reducedMotion} />
      {PHOTOS.map((ph, i) => (
        <div key={ph.src} ref={(el) => (refs.current[i] = el)} className={`photosky__layer photosky__layer--${ph.kind}`}>
          <img src={phone(ph.src)} alt="" decoding="async" fetchpriority={i === 0 ? 'high' : 'low'} loading={i < 2 ? 'eager' : 'lazy'} />
          {ph.kind === 'sun' && <div className="photosky__glow" />}
        </div>
      ))}
    </div>
  );
}
