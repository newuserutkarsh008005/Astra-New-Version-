import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, BufferAttribute, BufferGeometry, ShaderMaterial } from 'three';

const vert = /* glsl */ `
  attribute float aSize; attribute float aSeed;
  uniform float uTime; uniform float uPixelRatio;
  varying float vAlpha; varying float vWarm; varying float vBig;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.65 + 0.35 * sin(uTime * (0.6 + aSeed * 1.8) + aSeed * 40.0);
    vAlpha = tw; vWarm = step(0.45, aSeed); vBig = step(2.5, aSize);
    gl_PointSize = aSize * uPixelRatio * (90.0 / -mv.z);
  }`;
const frag = /* glsl */ `
  varying float vAlpha; varying float vWarm; varying float vBig;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d); a *= a;
    vec3 col = mix(vec3(0.95, 0.94, 0.92), vec3(1.0, 0.80, 0.48), vWarm);
    // Sparkle spikes on the brightest stars.
    vec2 c = abs(gl_PointCoord - 0.5);
    float spike = max(smoothstep(0.04, 0.0, c.x), smoothstep(0.04, 0.0, c.y)) * smoothstep(0.5, 0.0, d) * vBig;
    gl_FragColor = vec4(col, (a + spike * 0.8) * vAlpha);
  }`;

export default function Starfield({ count, animate }) {
  const mat = useRef();
  const geometry = useMemo(() => {
    const pos = new Float32Array(count * 3), size = new Float32Array(count), seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      // Shell between r=40 and r=160 so stars sit behind everything.
      const r = 40 + Math.random() * 120, t = Math.random() * Math.PI * 2, p = Math.acos(2 * Math.random() - 1);
      pos.set([r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t)], i * 3);
      size[i] = Math.random() < 0.06 ? 2.6 + Math.random() * 2 : 0.6 + Math.random() * 1.4;
      seed[i] = Math.random();
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aSize', new BufferAttribute(size, 1));
    g.setAttribute('aSeed', new BufferAttribute(seed, 1));
    return g;
  }, [count]);
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
  }), []);
  useEffect(() => () => { geometry.dispose(); }, [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((s, dt) => {
    if (!animate) return;
    material.uniforms.uTime.value = s.clock.elapsedTime;
    mat.current.rotation.y += dt * 0.004;
  });
  return <points ref={mat} geometry={geometry} material={material} frustumCulled={false} />;
}
