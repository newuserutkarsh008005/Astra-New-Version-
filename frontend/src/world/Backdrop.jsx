import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { LinearMipmapLinearFilter, ShaderMaterial, SRGBColorSpace, TextureLoader } from 'three';
import { skyChapter } from './sky.js';

/*
 * A distinct deep-space environment per chapter, drawn as a screen-filling layer behind the 3D scenes.
 * Real telescope photographs (NASA, ESA, CSA, STScI / James Webb Space Telescope, CC BY 4.0; credited in
 * the closing chapter), each cover-cropped around a focal point, slowly pushed in as the reader scrolls,
 * with two layers of procedural drifting dust on top so the still never reads as a flat wallpaper.
 */
export const BACKDROPS = [
  { file: 'cliffs.jpg', focus: [0.5, 0.42], gain: 0.62, tint: [1.0, 0.72, 0.42] },    // 0 Creation  - Cosmic Cliffs, Carina
  { file: 'tarantula.jpg', focus: [0.5, 0.5], gain: 0.55, tint: [0.95, 0.7, 0.6] },  // 1 Light     - Tarantula Nebula, 30 Doradus
  { file: 'pillars.jpg', focus: [0.42, 0.5], gain: 0.5, tint: [0.75, 0.6, 0.45] },    // 2 Order     - Pillars of Creation
  { file: 'quintet.jpg', focus: [0.5, 0.5], gain: 0.6, tint: [0.75, 0.68, 0.8] },     // 3 Collide   - Stephan's Quintet
  { file: 'protostar.jpg', focus: [0.5, 0.5], gain: 0.62, tint: [1.0, 0.55, 0.3] },   // 4 Human     - protostar L1527, a star being born
  { file: 'rhooph.jpg', focus: [0.5, 0.5], gain: 0.55, tint: [0.85, 0.7, 0.65] },     // 5 Kin       - Rho Ophiuchi
  { file: 'ngc346.jpg', focus: [0.5, 0.45], gain: 0.5, tint: [0.7, 0.55, 0.75] },     // 6 Guides    - NGC 346
  { file: 'wr124.jpg', focus: [0.5, 0.5], gain: 0.58, tint: [0.95, 0.65, 0.55] },     // 7 Cycle     - Wolf-Rayet 124
  { file: 'cartwheel.jpg', focus: [0.5, 0.5], gain: 0.6, tint: [0.7, 0.65, 0.85] },   // 8 Change    - Cartwheel Galaxy
  { file: 'deepfield.jpg', focus: [0.5, 0.5], gain: 0.7, tint: [0.6, 0.62, 0.8] },    // 9 Journey   - Webb's First Deep Field, SMACS 0723
];

const vert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }`;
const frag = /* glsl */ `
  uniform sampler2D uMap; uniform float uOpacity, uGain, uImgAspect, uViewAspect, uZoom, uTime, uSeed;
  uniform vec2 uFocus, uDrift; uniform vec3 uTint; varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.07 + 1.3; a *= 0.5; } return v; }
  void main(){
    // Cover-fit the photograph around its focal point.
    vec2 s = uViewAspect > uImgAspect ? vec2(1.0, uImgAspect / uViewAspect) : vec2(uViewAspect / uImgAspect, 1.0);
    s /= uZoom;
    vec2 uv = uFocus + (vUv - 0.5) * s + uDrift;
    uv = clamp(uv, vec2(0.001), vec2(0.999));
    vec3 c = texture2D(uMap, uv).rgb;
    // Gentle grade: lift contrast, keep blacks deep.
    c = pow(c, vec3(1.12)) * uGain;
    // Volumetric dust: two parallax layers of fbm, lit by the photograph's own blurred colour.
    vec3 amb = texture2D(uMap, uv, 6.0).rgb;
    vec2 p = vUv * vec2(uViewAspect, 1.0);
    float d1 = fbm(p * 2.2 + vec2(uTime * 0.012, uSeed));
    float d2 = fbm(p * 5.0 - vec2(uTime * 0.02, uSeed * 0.5) + d1);
    float dust = smoothstep(0.45, 0.95, d1) * 0.55 + smoothstep(0.55, 1.0, d2) * 0.3;
    c += (amb * 0.8 + uTint * 0.08) * dust * 0.35;
    // Dark lanes between the clouds deepen the space.
    c *= 0.82 + 0.18 * smoothstep(0.25, 0.65, d1);
    // Shift the whole frame toward dark space: crush the mids, then a deep vignette.
    c = pow(c, vec3(1.5)) * 0.55;
    float vig = smoothstep(1.05, 0.25, length((vUv - 0.5) * vec2(uViewAspect, 1.0) * 0.9));
    c *= mix(0.12, 1.0, vig);
    gl_FragColor = vec4(c * uOpacity, 1.0);
  }`;

const loader = new TextureLoader();

export default function Backdrop({ hires, animate }) {
  const { size } = useThree();
  const mats = useMemo(() => BACKDROPS.map((b, i) => {
    const map = loader.load(`/space/${hires ? '' : 'sm/'}${b.file}`, (t) => {
      mat.uniforms.uImgAspect.value = t.image.width / t.image.height;
    });
    map.colorSpace = SRGBColorSpace; map.minFilter = LinearMipmapLinearFilter; map.anisotropy = 4;
    const mat = new ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false, transparent: true,
      blending: 2 /* AdditiveBlending */, toneMapped: false,
      uniforms: {
        uMap: { value: map }, uOpacity: { value: 0 }, uGain: { value: b.gain }, uImgAspect: { value: 1.6 },
        uViewAspect: { value: 1 }, uZoom: { value: 1.1 }, uTime: { value: 0 }, uSeed: { value: i * 7.3 },
        uFocus: { value: b.focus }, uDrift: { value: [0, 0] }, uTint: { value: b.tint },
      },
    });
    return mat;
  }), [hires]);
  useEffect(() => () => mats.forEach((m) => { m.uniforms.uMap.value.dispose(); m.dispose(); }), [mats]);

  useFrame((s) => {
    const c = skyChapter.value, aspect = size.width / size.height;
    mats.forEach((m, i) => {
      const k = Math.max(0, 1 - Math.abs(c - i));
      const d = Math.max(-1, Math.min(1, c - i));
      const u = m.uniforms;
      u.uOpacity.value = k * k * (3 - 2 * k);
      u.uViewAspect.value = aspect;
      // Push in through each environment: arrive wide, leave close.
      u.uZoom.value = 1.08 + (d + 1) * 0.09;
      u.uDrift.value = [d * 0.012, -d * 0.008];
      if (animate) u.uTime.value = s.clock.elapsedTime;
    });
  });

  return mats.map((m, i) => (
    <mesh key={i} material={m} renderOrder={-10 + i} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  ));
}
