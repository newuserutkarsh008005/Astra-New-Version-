import { useEffect, useRef } from 'react';
import { scroll } from '../lib/scroll.js';

/**
 * 3D star volume behind the photographs: stars live in a (x, y, z) box and are
 * perspective-projected, so scrolling flies the camera forward through them and
 * near stars streak past faster than far ones (real parallax by depth).
 */
export default function DeepSpace({ reducedMotion }) {
  const ref = useRef(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv.getContext('2d');
    const DEPTH = 1000;
    let w = 0, h = 0, dpr = 1, raf;
    const mobile = window.innerWidth < 768;
    const n = mobile ? 350 : 1400;
    const stars = Array.from({ length: n }, () => ({
      x: (Math.random() - 0.5) * 2400,
      y: (Math.random() - 0.5) * 2400,
      z: Math.random() * DEPTH,
      t: Math.random(), // tint: mostly white, some blue, a few warm
      b: 0.5 + Math.random() * 0.5,
    }));
    const resize = () => {
      dpr = mobile ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let cam = scroll.progress * DEPTH * 6, last = cam, time = 0;
    const draw = () => {
      time += reducedMotion ? 0 : 0.15;
      const target = reducedMotion ? 0 : scroll.progress * DEPTH * 6 + time;
      cam += (target - cam) * 0.1;
      const speed = Math.min(Math.abs(cam - last), 40);
      last = cam;
      ctx.clearRect(0, 0, w, h);
      const f = Math.max(w, h) * 0.6, cx = w / 2, cy = h / 2;
      // Bucket by colour and alpha so the frame is a handful of draw calls, not one per star.
      const buckets = new Map();
      const streak = speed > 2;
      for (const s of stars) {
        let z = (s.z - cam) % DEPTH;
        if (z <= 0) z += DEPTH;
        const k = f / z;
        const px = cx + s.x * k, py = cy + s.y * k;
        if (px < -20 || px > w + 20 || py < -20 || py > h + 20) continue;
        const near = 1 - z / DEPTH;
        const r = Math.max(0.3, near * 2.2);
        const a = Math.min(1, near * 1.4) * s.b;
        const col = s.t < 0.75 ? '255,255,255' : s.t < 0.92 ? '170,200,255' : '255,210,160';
        const isStreak = streak && near > 0.3;
        const key = `${isStreak ? 's' : 'd'}${col},${(Math.round(a * 8) / 8).toFixed(3)}`;
        let b = buckets.get(key);
        if (!b) { b = []; buckets.set(key, b); }
        if (isStreak) {
          const k2 = f / (z + speed * 2);
          b.push(px, py, cx + s.x * k2, cy + s.y * k2, r);
        } else b.push(px, py, r);
      }
      ctx.lineCap = 'round';
      for (const [key, b] of buckets) {
        const style = `rgba(${key.slice(1)})`;
        if (key[0] === 's') {
          ctx.strokeStyle = style;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (let i = 0; i < b.length; i += 5) { ctx.moveTo(b[i], b[i + 1]); ctx.lineTo(b[i + 2], b[i + 3]); }
          ctx.stroke();
        } else {
          ctx.fillStyle = style;
          ctx.beginPath();
          for (let i = 0; i < b.length; i += 3) { const r = b[i + 2]; ctx.rect(b[i] - r, b[i + 1] - r, r * 2, r * 2); }
          ctx.fill();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [reducedMotion]);

  return <canvas ref={ref} className="photosky__space" aria-hidden="true" />;
}
