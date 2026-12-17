import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, MathUtils } from 'three';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import { LENGTHS, chapterAt, chapterBlend, chapterStarts, desktopKeyframes, mobileKeyframes } from '../lib/rig.js';
import CameraRig from './CameraRig.jsx';
import Starfield from './Starfield.jsx';
import Nebula from './Nebula.jsx';
import Scenes from './Scenes.jsx';
import Backdrop from './Backdrop.jsx';
import { scroll } from '../lib/scroll.js';
import { skyChapter, sunRise } from './sky.js';

/** Eases the shared sky uniform towards the chapter the reader is in. */
function SkyDriver({ starts, reducedMotion }) {
  const first = useRef(true);
  useFrame((_, dt) => {
    const target = reducedMotion ? chapterAt(scroll.progress, starts) : chapterBlend(scroll.progress, starts);
    // Snap on the first frame and on big jumps (e.g. the browser restoring scroll after a reload),
    // so the sky never sweeps back through earlier chapters - which flashed the sun.
    const snap = first.current || Math.abs(target - skyChapter.value) > 0.75;
    skyChapter.value = snap ? target : MathUtils.damp(skyChapter.value, target, reducedMotion ? 2 : 4, dt);
    // The sun rises over the first ~half of the opening chapter; reduced motion shows it already risen.
    const rise = reducedMotion ? 1 : MathUtils.clamp(0.12 + (scroll.progress / (starts[1] * 0.5)) * 0.88, 0, 1);
    sunRise.value = snap ? rise : MathUtils.damp(sunRise.value, rise, 5, dt);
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
      gl={{ antialias: tier.name !== 'low', powerPreference: 'high-performance', stencil: false, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      camera={{ fov: layout === 'mobile' ? 55 : 42, near: 0.1, far: 500, position: [0, 1.5, 72] }}
      onCreated={({ gl }) => gl.setClearColor('#010206')}
    >
      <CameraRig keyframes={keyframes} starts={starts} reducedMotion={reducedMotion} pointer={tier.pointer} />
      <ambientLight intensity={0.18} color="#1a2238" />
      <hemisphereLight args={['#e6cf9c', '#070b18', 0.2]} />
      <directionalLight position={[-20, 12, 30]} intensity={1.4} color="#fff1dc" />
      <pointLight position={[0, 0, 0]} intensity={60} decay={2} distance={40} color="#ffd9a0" />
      <SkyDriver starts={starts} reducedMotion={reducedMotion} />
      <Backdrop hires={tier.name !== 'low'} animate={animate} />
      <Nebula octaves={tier.nebulaOctaves} animate={animate} />
      <Starfield count={tier.stars} animate={animate} />
      <Scenes animate={animate} />
      {tier.name !== 'low' && (
        <EffectComposer multisampling={0} disableNormalPass>
          <Bloom intensity={0.9} luminanceThreshold={0.6} luminanceSmoothing={0.2} mipmapBlur />
          <Vignette offset={0.25} darkness={0.7} />
        </EffectComposer>
      )}
      <Ready onReady={onReady} />
    </Canvas>
  );
}
