import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, DoubleSide, RingGeometry, ShaderMaterial, SRGBColorSpace, TextureLoader } from 'three';
import { skyChapter, sunRise } from './sky.js';

/**
 * One full-screen "world" per chapter, crossfaded by the shared sky chapter:
 * 0 the rising sun · 1 a planetary orbit · 2 the Helix Nebula · 3 the Moon · 4 Andromeda.
 * Planet maps: Solar System Scope (CC BY 4.0). Nebula and galaxy photographs: NASA (public domain).
 */
export const weight = (c, i) => Math.max(0, 1 - Math.abs(c - i));
const loader = new TextureLoader();
const cache = new Map();
function tex(name) {
  if (!cache.has(name)) {
    const t = loader.load(`/textures/${name}`);
    t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
    cache.set(name, t);
  }
  return cache.get(name);
}

/** Fade helper: drives materials' opacity and the group's visibility from the chapter weight. */
function useFade(index, group, mats, scaleIn = true) {
  useFrame(() => {
    if (!group.current) return;
    const k0 = weight(skyChapter.value, index);
    // A scene already passed clears out quickly so it never lingers over the next chapter.
    const k = skyChapter.value > index ? Math.max(0, 1 - (skyChapter.value - index) * 1.8) : k0;
    // Fly-through: a scene ahead waits deep in space and approaches; once
    // passed it keeps coming towards the camera and slides out of frame.
    const d = Math.max(-1, Math.min(1, skyChapter.value - index));
    group.current.position.z = d < 0 ? d * 45 : d * 26;
    group.current.visible = k > 0.005;
    mats.forEach((m) => {
      if (!m.current) return;
      if (m.current.uniforms?.uOpacity) m.current.uniforms.uOpacity.value = k;
      else m.current.opacity = k * (m.current.userData.base ?? 1);
    });
    if (scaleIn) group.current.scale.setScalar(0.82 + 0.18 * k);
  });
}

/* ---------- 0 · The rising sun ---------- */
// Corona: a soft radial glow with slowly turning rays, drawn additively behind the disc.
const coronaFrag = /* glsl */ `
  uniform float uOpacity; uniform float uTime; uniform float uRise; varying vec2 vUv;
  float hash(float n){ return fract(sin(n) * 43758.5453); }
  float noise(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(hash(i), hash(i + 1.0), f); }
  void main(){
    vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
    float glow = exp(-r * 5.5) * 1.6 + exp(-r * 2.2) * 0.35;
    float rays = noise(a * 9.0 + uTime * 0.05) * 0.6 + noise(a * 23.0 - uTime * 0.03) * 0.4;
    rays = pow(rays, 3.0) * exp(-r * 2.6) * 1.4;
    float fade = 1.0 - smoothstep(0.7, 1.0, r);
    vec3 col = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.86, 0.6), exp(-r * 4.0));
    gl_FragColor = vec4(col * (glow + rays) * fade * uOpacity * (0.35 + 0.65 * uRise), 1.0);
  }`;

function RisingSun({ animate }) {
  const group = useRef(), lift = useRef(), body = useRef(), bodyMat = useRef();
  const corona = useMemo(() => new ShaderMaterial({
    uniforms: { uOpacity: { value: 1 }, uTime: { value: 0 }, uRise: sunRise },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: coronaFrag, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  }), []);
  useEffect(() => () => corona.dispose(), [corona]);
  useFade(0, group, [{ current: corona }], false);
  useFrame((s, dt) => {
    const r = sunRise.value, e = 1 - Math.pow(1 - r, 3);
    if (lift.current) lift.current.position.y = -16 + 16 * e;
    if (bodyMat.current) {
      bodyMat.current.opacity = Math.min(1, r * 1.4) * weight(skyChapter.value, 0);
      // Deep ember red low on the horizon, warming to gold as it climbs.
      bodyMat.current.color.setRGB(1.6 + 0.6 * e, 0.55 + 0.9 * e, 0.25 + 0.55 * e);
    }
    if (animate) { corona.uniforms.uTime.value = s.clock.elapsedTime; if (body.current) body.current.rotation.y += dt * 0.02; }
  });
  return (
    <group ref={group}>
      <group ref={lift}>
        <mesh material={corona} renderOrder={1}><planeGeometry args={[46, 46]} /></mesh>
        <mesh ref={body} renderOrder={2}>
          <sphereGeometry args={[4.4, 128, 96]} />
          <meshBasicMaterial ref={bodyMat} map={tex('sun.jpg')} transparent toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/* ---------- 1 · Orbit (the celestial order) ---------- */
const ORBITS = [
  { r: 3.2, s: 0.22, m: 'mercury.jpg', v: 0.9 }, { r: 4.6, s: 0.34, m: 'venus_surface.jpg', v: 0.6 },
  { r: 6.2, s: 0.38, m: 'earth_daymap.jpg', v: 0.45 }, { r: 8, s: 0.28, m: 'mars.jpg', v: 0.32 },
  { r: 10.6, s: 0.8, m: 'jupiter.jpg', v: 0.18 }, { r: 13.4, s: 0.6, m: 'neptune.jpg', v: 0.12 },
];
function Orbit({ animate }) {
  const group = useRef(), planets = useRef([]);
  const lineMats = useMemo(() => ORBITS.map(() => ({ current: null })), []);
  const bodyMats = useMemo(() => ORBITS.map(() => ({ current: null })), []);
  const core = useRef();
  const rings = useMemo(() => ORBITS.map((o) => new RingGeometry(o.r - 0.012, o.r + 0.012, 192, 1)), []);
  useEffect(() => () => rings.forEach((g) => g.dispose()), [rings]);
  useFade(2, group, [...lineMats, ...bodyMats, core]);
  useFrame((s) => {
    const t = animate ? s.clock.elapsedTime : 0;
    planets.current.forEach((p, i) => { if (p) { const a = i * 1.7 + t * ORBITS[i].v * 0.25; p.position.set(Math.cos(a) * ORBITS[i].r, 0, Math.sin(a) * ORBITS[i].r); p.rotation.y = t * 0.2; } });
  });
  return (
    <group ref={group} rotation={[0.5, 0, 0.12]}>
      <mesh><sphereGeometry args={[0.9, 64, 40]} /><meshBasicMaterial ref={core} map={tex('sun.jpg')} color="#ffd8a0" transparent toneMapped={false} /></mesh>
      {ORBITS.map((o, i) => (
        <group key={o.r}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} geometry={rings[i]}>
            <meshBasicMaterial ref={lineMats[i]} color="#9a8a6a" side={DoubleSide} transparent depthWrite={false} userData={{ base: 0.22 }} />
          </mesh>
          <mesh ref={(m) => { planets.current[i] = m; }}>
            <sphereGeometry args={[o.s, 48, 32]} />
            <meshStandardMaterial ref={bodyMats[i]} map={tex(o.m)} roughness={1} transparent />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ---------- Photograph plane: additive, with a soft circular edge so no frame shows ---------- */
const photoFrag = /* glsl */ `
  uniform sampler2D uMap; uniform float uOpacity; uniform float uGain; varying vec2 vUv;
  void main(){
    vec3 c = texture2D(uMap, vUv).rgb;
    float edge = 1.0 - smoothstep(0.32, 0.5, length(vUv - 0.5));
    gl_FragColor = vec4(c * uGain * edge * uOpacity, 1.0);
  }`;
function Photo({ index, file, size, gain = 1, rotation, animate, spin = 0 }) {
  const group = useRef(), plane = useRef();
  const mat = useMemo(() => new ShaderMaterial({
    uniforms: { uMap: { value: tex(file) }, uOpacity: { value: 1 }, uGain: { value: gain } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: photoFrag, transparent: true, blending: AdditiveBlending, depthWrite: false,
  }), [file, gain]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFade(index, group, [{ current: mat }]);
  useFrame((_, dt) => { if (animate && spin && plane.current) plane.current.rotation.z += dt * spin; });
  return (
    <group ref={group} rotation={rotation}>
      <mesh ref={plane} material={mat}><planeGeometry args={[size, size]} /></mesh>
    </group>
  );
}

/* ---------- 3 · The Moon ---------- */
function Moon({ animate }) {
  const group = useRef(), body = useRef(), mat = useRef();
  useFade(6, group, [mat]);
  useFrame((_, dt) => { if (animate && body.current) body.current.rotation.y += dt * 0.015; });
  return (
    <group ref={group}>
      <mesh ref={body}>
        <sphereGeometry args={[3.4, 128, 96]} />
        <meshStandardMaterial ref={mat} map={tex('moon.jpg')} bumpMap={tex('moon.jpg')} bumpScale={0.6} roughness={1} transparent />
      </mesh>
    </group>
  );
}

export default function Scenes({ animate }) {
  return (
    <>
      <RisingSun animate={animate} />
      <Orbit animate={animate} />
      <Photo index={9} file="helix.jpg" size={22} gain={0.9} animate={animate} spin={0.006} />
      <Moon animate={animate} />
      <Photo index={9} file="galaxy.jpg" size={26} gain={1} rotation={[0, 0, 0.35]} animate={animate} spin={0.004} />
    </>
  );
}
