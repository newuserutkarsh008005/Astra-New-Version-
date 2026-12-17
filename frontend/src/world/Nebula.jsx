import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, ShaderMaterial } from 'three';
import { skyChapter } from './sky.js';

/*
 * One sky, five moods spread across ten chapters. uC (0..9) is mapped to 0..4:
 * 0 Creation  - near-black, golden clouds curtaining the Source.
 * 1 Order     - cooler deep blue, a pale-gold ecliptic band of star dust across the sky.
 * 2 Human     - an amber dusk horizon rises from below; clouds sink low.
 * 3 Guides    - clear night of an observatory: deep teal-navy, silver haze, faint champagne veils overhead.
 * 4 Journey   - dawn: the horizon turns peach and ivory, the upper sky lifts to dusty blue.
 */
const frag = (octaves) => /* glsl */ `
  uniform float uTime; uniform float uC; varying vec3 vDir;
  float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float v = 0.0, a = 0.5; for (int i = 0; i < ${octaves}; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
  float w(float i){ return clamp(1.0 - abs(uC * (4.0 / 9.0) - i), 0.0, 1.0); }
  void main() {
    vec3 d = normalize(vDir);
    vec3 q = d * 2.4 + vec3(0.0, 0.0, uTime * 0.008);
    float n = fbm(q + fbm(q * 1.6));
    float w0 = w(0.0), w1 = w(1.0), w2 = w(2.0), w3 = w(3.0), w4 = w(4.0);
    float up = d.y;
    vec3 gold = vec3(0.78, 0.55, 0.26), ivory = vec3(1.0, 0.92, 0.76);

    // Base sky per chapter.
    vec3 s0 = mix(vec3(0.012, 0.02, 0.05), vec3(0.03, 0.05, 0.11), smoothstep(-0.2, 0.8, up));
    vec3 s1 = mix(vec3(0.012, 0.022, 0.06), vec3(0.025, 0.045, 0.11), smoothstep(-0.4, 0.6, up));
    vec3 s2 = mix(vec3(0.30, 0.15, 0.06), vec3(0.03, 0.04, 0.09), smoothstep(-0.55, 0.25, up));
    vec3 s3 = mix(vec3(0.02, 0.06, 0.08), vec3(0.01, 0.025, 0.05), smoothstep(-0.3, 0.7, up));
    vec3 s4 = mix(mix(vec3(0.45, 0.28, 0.18), vec3(0.16, 0.12, 0.14), smoothstep(-0.5, -0.1, up)),
                  vec3(0.04, 0.06, 0.12), smoothstep(-0.1, 0.6, up));
    vec3 sky = s0*w0 + s1*w1 + s2*w2 + s3*w3 + s4*w4;

    // 0: golden curtains on the flanks.
    float flank = smoothstep(0.15, 0.75, abs(d.x)) * exp(-pow(up * 1.6, 2.0));
    float c0 = smoothstep(0.38, 0.88, n) * (0.15 + flank * 1.1);
    vec3 col0 = mix(mix(gold * 0.45, gold, smoothstep(0.45, 0.8, n)), ivory, smoothstep(0.75, 0.98, n) * 0.7);

    // 1: an ecliptic band of dust swept diagonally, with fine grain.
    float band = exp(-pow((up + d.x * 0.45 - 0.05) * 3.2, 2.0));
    float grain = noise(d * 90.0);
    float c1 = band * (0.25 + smoothstep(0.4, 0.9, n) * 0.9) + band * smoothstep(0.75, 1.0, grain) * 0.6;
    vec3 col1 = mix(vec3(0.55, 0.6, 0.75), ivory, smoothstep(0.5, 0.9, n));

    // 2: low warm clouds hugging the horizon.
    float low = exp(-pow((up + 0.25) * 3.0, 2.0));
    float c2 = smoothstep(0.35, 0.85, n) * low * 1.2;
    vec3 col2 = mix(vec3(0.85, 0.45, 0.18), vec3(1.0, 0.8, 0.55), smoothstep(0.55, 0.9, n));

    // 3: thin champagne veils high overhead and a silver haze.
    float veil = smoothstep(0.1, 0.8, up) * smoothstep(0.55, 0.75, fbm(vec3(d.x * 3.0, up * 9.0 + uTime * 0.01, d.z * 3.0)));
    float c3 = veil * 0.6 + smoothstep(0.5, 0.95, n) * 0.12;
    vec3 col3 = mix(vec3(0.55, 0.68, 0.72), vec3(0.9, 0.82, 0.62), veil);

    // 4: dawn haze glowing near the horizon.
    float c4 = smoothstep(0.4, 0.9, n) * exp(-pow((up + 0.3) * 2.6, 2.0)) * 0.6;
    vec3 col4 = mix(vec3(1.0, 0.75, 0.55), vec3(1.0, 0.95, 0.85), smoothstep(0.5, 0.9, n));

    vec3 gas = col0*c0*w0 + col1*c1*w1 + col2*c2*w2 + col3*c3*w3 + col4*c4*w4;
    float halo = pow(max(-d.z, 0.0), 6.0);
    sky += vec3(0.25, 0.16, 0.06) * halo * 0.35 * (1.0 - w3 * 0.6);
    gl_FragColor = vec4((sky * 0.6 + gas * 0.32) * 0.3, 1.0);
  }`;
const vert = /* glsl */ `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export default function Nebula({ octaves, animate }) {
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: vert, fragmentShader: frag(octaves), side: BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uC: skyChapter },
  }), [octaves]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((s) => { if (animate) material.uniforms.uTime.value = s.clock.elapsedTime; });
  return (
    <mesh material={material} renderOrder={-1}>
      <sphereGeometry args={[190, 48, 24]} />
    </mesh>
  );
}
