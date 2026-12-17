import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, MathUtils } from 'three';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import { LENGTHS, chapterAt, chapterBlend, chapterStarts, desktopKeyframes, mobileKeyframes } from '../lib/rig.js';
import CameraRig from './CameraRig.jsx';
import Starfield from './Starfield.jsx';
import Nebula from './Nebula.jsx';
import Sanctum, { SunArc } from './Sanctum.jsx';
import RayWeb from './RayWeb.jsx';
import { scroll } from '../lib/scroll.js';
import { skyChapter } from './sky.js';

/** Eases the shared sky uniform towards the chapter the reader is in. */
function SkyDriver({ starts, reducedMotion }) {
  const first = useRef(true);
  useFrame((_, dt) => {
    const target = reducedMotion ? chapterAt(scroll.progress, starts) : chapterBlend(scroll.progress, starts);
    skyChapter.value = first.current ? target : MathUtils.damp(skyChapter.value, target, reducedMotion ? 2 : 4, dt);
    first.current = false;
  });
  return null;
}

function Ready({ onReady }) {
  const gl = useThree((s) => s.gl);
  const done = useRef(false);
  useEffect(() => {
    // Wait two frames so the first composited frame is on screen before the still fades out.
    let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => { if (!done.current) { done.current = true; onReady?.(); } }); });
    return () => cancelAnimationFrame(id);
  }, [gl, onReady]);
  return null;
}

/** The single persistent 3D world behind every chapter. Lazy-loaded; R3F disposes it on unmount. */
export default function World({ device, layout, onReady }) {
  const { tier, reducedMotion } = device;
  const starts = useMemo(() => chapterStarts(LENGTHS[layout]), [layout]);
  const keyframes = useMemo(() => (layout === 'mobile' ? mobileKeyframes : desktopKeyframes)(starts), [layout, starts]);
  const animate = !reducedMotion;

  return (
    <Canvas
      dpr={[1, tier.dpr]}
      gl={{ antialias: tier.name !== 'low', powerPreference: 'high-performance', stencil: false, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.3 }}
      camera={{ fov: layout === 'mobile' ? 55 : 42, near: 0.1, far: 500, position: [0, 1.5, 72] }}
      onCreated={({ gl }) => gl.setClearColor('#03050d')}
    >
      <CameraRig keyframes={keyframes} starts={starts} reducedMotion={reducedMotion} pointer={tier.pointer} />
      <ambientLight intensity={0.3} color="#1a2238" />
      <hemisphereLight args={['#e6cf9c', '#070b18', 0.4]} />
      <directionalLight position={[-20, 12, 30]} intensity={0.6} color="#e8b46a" />
      <SkyDriver starts={starts} reducedMotion={reducedMotion} />
      <Nebula octaves={tier.nebulaOctaves} animate={animate} />
      <Starfield count={tier.stars} animate={animate} />
      <SunArc>
        <RayWeb animate={animate} />
        <Sanctum animate={animate} />
      </SunArc>
      {tier.name !== 'low' && (
        <EffectComposer multisampling={0} disableNormalPass>
          <Bloom intensity={0.9} luminanceThreshold={0.6} luminanceSmoothing={0.2} mipmapBlur />
          <Vignette offset={0.3} darkness={0.45} />
        </EffectComposer>
      )}
      <Ready onReady={onReady} />
    </Canvas>
  );
}
