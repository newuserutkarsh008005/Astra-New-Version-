import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, Color } from 'three';
import { glowTexture } from './textures/procedural.js';
import { skyChapter } from './sky.js';

/**
 * The Source tells one day as one life, driven by the shared sky chapter:
 * 0 ignition (white-gold, radiant) · 1 order (calm hub of the wheel) · 2 human (sunset, sinking amber)
 * 3 guides (night: a small silver moon) · 4 journey (sunrise, rising peach-gold).
 */
const BEATS = [
  { core: '#fff8ec', halo: '#e9b98a', y: 0, s: 1, h: 22, o: 0.55, l: 320 },
  { core: '#ffe6bc', halo: '#d9a46a', y: 0, s: 0.72, h: 14, o: 0.4, l: 220 },
  { core: '#ffa060', halo: '#ff7a3a', y: -3, s: 1.3, h: 30, o: 0.7, l: 240 },
  { core: '#e4ebf7', halo: '#8fa6cc', y: 1.5, s: 0.55, h: 11, o: 0.28, l: 80 },
  { core: '#ffd6a6', halo: '#f5b07a', y: -1, s: 1.05, h: 26, o: 0.6, l: 300 },
].map((b) => ({ ...b, core: new Color(b.core), halo: new Color(b.halo) }));

const w = (c, i) => Math.max(0, 1 - Math.abs(c - i));
const mix = (c, key) => BEATS.reduce((a, b, i) => a + b[key] * w(c, i), 0);
const mixColor = (c, key, out) => {
  out.setRGB(0, 0, 0);
  BEATS.forEach((b, i) => { const k = w(c, i); out.r += b[key].r * k; out.g += b[key].g * k; out.b += b[key].b * k; });
  return out;
};

/** Moves the Source and its ray web together along the day's arc. */
export function SunArc({ children }) {
  const g = useRef();
  useFrame(() => { if (g.current) g.current.position.y = mix(skyChapter.value, 'y'); });
  return <group ref={g}>{children}</group>;
}

export default function Sanctum({ animate }) {
  const glow = useMemo(() => glowTexture(), []);
  useEffect(() => () => glow.dispose(), [glow]);
  const core = useRef(), coreMat = useRef(), inner = useRef(), innerMat = useRef(), halo = useRef(), haloMat = useRef(), light = useRef();
  useFrame((s) => {
    if (!core.current) return;
    const c = skyChapter.value;
    const breathe = animate ? 1 + Math.sin(s.clock.elapsedTime * 0.6) * 0.04 : 1;
    const sc = mix(c, 's'), hs = mix(c, 'h') * breathe;
    core.current.scale.setScalar(sc);
    inner.current.scale.set(9 * sc, 9 * sc, 1);
    halo.current.scale.set(hs, hs, 1);
    // Overdrive the disc so it stays the brightest thing and blooms, never a flat matte coin.
    mixColor(c, 'core', innerMat.current.color);
    coreMat.current.color.copy(innerMat.current.color).multiplyScalar(1.5);
    mixColor(c, 'halo', haloMat.current.color);
    haloMat.current.opacity = mix(c, 'o');
    light.current.color.copy(haloMat.current.color);
    light.current.intensity = mix(c, 'l');
  });
  return (
    <group>
      <mesh ref={core}>
        <sphereGeometry args={[1.1, 48, 32]} />
        <meshBasicMaterial ref={coreMat} toneMapped={false} />
      </mesh>
      <sprite ref={inner} scale={[9, 9, 1]}>
        <spriteMaterial ref={innerMat} map={glow} blending={AdditiveBlending} depthWrite={false} transparent toneMapped={false} />
      </sprite>
      <sprite ref={halo} scale={[22, 22, 1]}>
        <spriteMaterial ref={haloMat} map={glow} blending={AdditiveBlending} depthWrite={false} transparent toneMapped={false} />
      </sprite>
      <pointLight ref={light} decay={2} distance={80} />
    </group>
  );
}
