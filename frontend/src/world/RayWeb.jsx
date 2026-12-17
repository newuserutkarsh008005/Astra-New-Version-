import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { skyChapter } from './sky.js';
import { AdditiveBlending, DoubleSide, ShaderMaterial } from 'three';

const vert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const frag = /* glsl */ `
  uniform float uTime; uniform float uC; varying vec2 vUv;
  float w(float i){ return clamp(1.0 - abs(uC - i), 0.0, 1.0); }
  float h(float x){ return fract(sin(x * 127.1) * 43758.5453); }
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p), a = atan(p.y, p.x);
    float fade = smoothstep(1.0, 0.1, r) * smoothstep(1.0, 0.3, r);
    // Fine radial rays of varied length and brightness.
    float idx = floor((a + 3.14159) / 6.28318 * 180.0);
    float ray = smoothstep(0.35, 0.0, abs(fract((a + 3.14159) / 6.28318 * 180.0) - 0.5) * 2.0 - 0.6);
    ray *= step(r, 0.25 + h(idx) * 0.75) * (0.25 + h(idx + 7.0) * 0.75);
    ray *= 0.75 + 0.25 * sin(uTime * 0.5 + idx);
    // Concentric rings, a cage of light.
    float ring = 0.0;
    for (int i = 1; i <= 7; i++) { float rr = float(i) * 0.125; ring += smoothstep(0.004, 0.0, abs(r - rr)) * (1.0 - rr); }
    // Twelve spokes and a slowly turning web of chords.
    float spokes = smoothstep(0.006, 0.0, abs(sin(a * 6.0)) * r) * step(r, 0.9);
    float web = 0.0;
    for (int k = 0; k < 6; k++) {
      float t = float(k) * 0.5236 + uTime * 0.01;
      vec2 n = vec2(cos(t), sin(t));
      web += smoothstep(0.004, 0.0, abs(abs(dot(p, n)) - 0.43)) * step(r, 0.62);
    }
    // Four-point starburst.
    float burst = (smoothstep(0.02, 0.0, abs(p.x)) + smoothstep(0.02, 0.0, abs(p.y))) * smoothstep(0.9, 0.0, r);
    float core = exp(-r * 9.0);
    // Order: the cage resolves into a zodiac wheel with 360 degree ticks and 12 house marks.
    float deg = abs(fract((a + 3.14159) / 6.28318 * 72.0) - 0.5);
    float ticks = smoothstep(0.08, 0.0, deg) * step(0.78, r) * step(r, 0.82)
                + smoothstep(0.012, 0.0, abs(sin(a * 6.0)) * 0.1) * step(0.62, r) * step(r, 0.86);
    float zring = smoothstep(0.004, 0.0, abs(r - 0.62)) + smoothstep(0.004, 0.0, abs(r - 0.86));
    // Guides: the web becomes an observatory dome grid of meridians and parallels.
    float mer = 0.0;
    for (int k = 0; k < 8; k++) { float t = float(k) * 0.3927; mer += smoothstep(0.005, 0.0, abs(p.x - sin(t) * sqrt(max(0.0, 0.81 - p.y * p.y)))); }
    float par = smoothstep(0.006, 0.0, abs(fract(p.y * 5.0) - 0.5) * 0.2) * step(r, 0.9);
    float dome = (mer * 0.5 + par * 0.4) * step(r, 0.9);
    float W0 = w(0.0), W1 = w(1.0), W2 = w(2.0), W3 = w(3.0), W4 = w(4.0);
    ray *= W0 + W4 * 0.35 + W1 * 0.2;
    ring *= W0 + W1 * 0.6 + W2 * 0.3;
    web *= W0 + W2 * 0.5;
    spokes *= W0 + W1;
    burst *= W0 + W4 * 0.4 + W2 * 0.4 + W1 * 0.4 + W3 * 0.25;
    core *= 1.0 - W4 * 0.85 - W3 * 0.4 - W2 * 0.75;
    vec3 gold = vec3(1.0, 0.76, 0.42), white = mix(vec3(1.0, 0.97, 0.9), vec3(1.0, 0.55, 0.28), W2);
    vec3 col = gold * (ray * 0.22 + ring * 0.3 + spokes * 0.16 + web * 0.14 + (ticks * 0.35 + zring * 0.35) * W1 + dome * 0.18 * W3) + white * (burst * 0.35 + core * 1.2);
    gl_FragColor = vec4(col * fade, 1.0);
  }`;

/** A procedural web of rays and rings around the Source. Always faces the camera. */
export default function RayWeb({ animate, size = 46 }) {
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: AdditiveBlending,
    side: DoubleSide, toneMapped: false, uniforms: { uTime: { value: 0 }, uC: skyChapter },
  }), []);
  useEffect(() => () => material.dispose(), [material]);
  const spin = useRef(0);
  useFrame((s, dt) => {
    if (!animate) return;
    material.uniforms.uTime.value = s.clock.elapsedTime;
    // Order: the wheel slowly turns, the sky's clockwork.
    spin.current += Math.min(dt, 0.1) * 0.06 * Math.max(0, 1 - Math.abs(skyChapter.value - 1));
  });
  return (
    <mesh material={material} renderOrder={1} ref={(m) => { if (m) m.onBeforeRender = (_r, _s, cam) => { m.quaternion.copy(cam.quaternion); m.rotateZ(spin.current); } }}>
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}
