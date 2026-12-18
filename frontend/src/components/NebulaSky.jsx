import { useEffect, useRef } from 'react';
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer } from 'three';
import { scroll } from '../lib/scroll.js';

/*
 * A real 3D nebula: a fullscreen shader that ray-marches a few layers of 3D noise.
 * Scroll pushes the camera forward through the gas, so clouds drift past at different depths.
 * Sits under the DeepSpace stars and the photos. Mobile uses fewer layers; reduced motion freezes time.
 */
const frag = (layers) => /* glsl */ `
  precision mediump float;
  uniform vec2 uRes; uniform float uZ; uniform float uTime;
  float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; } return v; }
  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(uRes.x, uRes.y);
    vec3 col = vec3(0.0);
    for (int i = 0; i < ${layers}; i++) {
      float depth = float(i) + 1.0;
      // Each layer is a slice of gas at a different distance; nearer slices are bigger and move faster.
      vec3 p = vec3(uv * (3.0 / depth) * 2.2, uZ / depth + depth * 7.3 + uTime * 0.01);
      float d = fbm(p + noise(p * 1.7));
      d = smoothstep(0.45, 0.95, d);
      vec3 tint = mix(vec3(0.20, 0.25, 0.65), vec3(0.55, 0.18, 0.45), fract(depth * 0.37));
      tint = mix(tint, vec3(0.75, 0.50, 0.25), smoothstep(0.6, 1.0, fbm(p * 0.6 + 3.0)) * 0.6);
      col += tint * d * (0.42 / depth);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

export default function NebulaSky({ reducedMotion }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    let renderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' });
    } catch {
      return undefined; // no WebGL: the CSS gradient behind stays as the fallback
    }
    const mobile = window.innerWidth < 768;
    renderer.setPixelRatio(mobile ? 0.6 : Math.min(window.devicePixelRatio, 1) * 0.75);
    const scene = new Scene();
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const uniforms = { uRes: { value: [1, 1] }, uZ: { value: 0 }, uTime: { value: 0 } };
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: frag(mobile ? 2 : 3),
      depthTest: false,
      depthWrite: false,
    });
    const geometry = new PlaneGeometry(2, 2);
    scene.add(new Mesh(geometry, material));

    const resize = () => {
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      const v = renderer.getDrawingBufferSize(new Vector2());
      uniforms.uRes.value = [v.x, v.y];
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    let z = 0;
    let frame = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const dz = scroll.progress * 6 - z;
      z += dz * 0.08;
      // Gas drifts slowly: when the camera is nearly still, redraw every 3rd frame only.
      if (Math.abs(dz) < 0.002 && frame++ % 3 !== 0) return;
      uniforms.uZ.value = z;
      if (!reducedMotion) uniforms.uTime.value += 3;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [reducedMotion]);

  return <canvas ref={ref} className="photosky__nebula" aria-hidden="true" />;
}
