import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Chapters from '../chapters/Chapters.jsx';
import Chrome from '../chrome/Chrome.jsx';
import StaticCosmos from '../components/StaticCosmos.jsx';
import { hasWebGL, pickTier, readDeviceSignals } from '../lib/device.js';
import { LENGTHS, chapterStarts } from '../lib/rig.js';
import { useSmoothScroll } from '../lib/useSmoothScroll.js';
import './App.css';

const World = lazy(() => import('../world/World.jsx'));

export default function App() {
  const device = useMemo(() => {
    const s = readDeviceSignals();
    return { tier: pickTier(s), reducedMotion: s.reducedMotion, webgl: hasWebGL() };
  }, []);
  const layout = useMemo(() => (window.innerWidth < 768 ? 'mobile' : 'desktop'), []);
  const starts = useMemo(() => chapterStarts(LENGTHS[layout]), [layout]);
  const story = useRef(null);
  const chapter = useSmoothScroll(story, starts, device.reducedMotion);
  const [mountWorld, setMountWorld] = useState(false);
  const [worldReady, setWorldReady] = useState(false);

  // The opening line paints first (LCP); the 3D chunk loads once the browser is idle.
  useEffect(() => {
    if (!device.webgl) return;
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 300));
    const cancel = window.cancelIdleCallback || clearTimeout;
    const id = idle(() => setMountWorld(true), { timeout: 1500 });
    return () => cancel(id);
  }, [device.webgl]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="world" aria-hidden="true">
        <StaticCosmos className={`world__still ${worldReady ? 'is-hidden' : ''}`} />
        {mountWorld && (
          <Suspense fallback={null}>
            <World device={device} layout={layout} onReady={() => setWorldReady(true)} />
          </Suspense>
        )}
        <div className="world__shade" />
      </div>
      <Chrome chapter={chapter} />
      <Chapters ref={story} />
    </>
  );
}
