import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { chapterAt, ease, keyframeIndex } from '../lib/rig.js';
import { scroll } from '../lib/scroll.js';

const look = new Vector3();
const want = new Vector3();
const wantLook = new Vector3();

/**
 * Flies the camera along a scroll-driven spline. Reduced motion holds a still
 * pose per chapter and eases between poses instead of tracking every pixel.
 */
export default function CameraRig({ keyframes, starts, reducedMotion, pointer }) {
  const camera = useThree((s) => s.camera);
  const { posCurve, lookCurve, ps } = useMemo(() => ({
    posCurve: new CatmullRomCurve3(keyframes.map((k) => new Vector3(...k[1])), false, 'centripetal'),
    lookCurve: new CatmullRomCurve3(keyframes.map((k) => new Vector3(...k[2])), false, 'centripetal'),
    ps: keyframes.map((k) => k[0]),
  }), [keyframes]);
  const mouse = useRef({ x: 0, y: 0, sx: 0, sy: 0 });
  const first = useRef(true);

  useEffect(() => {
    if (!pointer || reducedMotion) return;
    const onMove = (e) => {
      mouse.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [pointer, reducedMotion]);

  useFrame((_, dt) => {
    const p = reducedMotion ? starts[chapterAt(scroll.progress, starts)] : scroll.progress;
    const raw = keyframeIndex(p, ps);
    const i = Math.floor(raw);
    const t = (i + ease(raw - i)) / (ps.length - 1);
    posCurve.getPoint(Math.min(1, t), want);
    lookCurve.getPoint(Math.min(1, t), wantLook);

    const m = mouse.current;
    m.sx = MathUtils.damp(m.sx, m.x, 2.5, dt);
    m.sy = MathUtils.damp(m.sy, m.y, 2.5, dt);
    const dist = want.distanceTo(wantLook);
    // About ±2.5° of parallax, expressed as a sideways offset of the look target.
    wantLook.x += m.sx * dist * 0.045;
    wantLook.y -= m.sy * dist * 0.03;

    if (first.current) {
      camera.position.copy(want); look.copy(wantLook); first.current = false;
    } else {
      const k = reducedMotion ? 2.2 : 6;
      camera.position.x = MathUtils.damp(camera.position.x, want.x, k, dt);
      camera.position.y = MathUtils.damp(camera.position.y, want.y, k, dt);
      camera.position.z = MathUtils.damp(camera.position.z, want.z, k, dt);
      look.x = MathUtils.damp(look.x, wantLook.x, k, dt);
      look.y = MathUtils.damp(look.y, wantLook.y, k, dt);
      look.z = MathUtils.damp(look.z, wantLook.z, k, dt);
    }
    camera.lookAt(look);
  });
  return null;
}
