import { Suspense, lazy, useMemo, useRef, useState } from 'react';
import Chapters from '../chapters/Chapters.jsx';
import Chrome from '../chrome/Chrome.jsx';
import OpeningScene from './OpeningScene.jsx';
import PhotoSky from '../components/PhotoSky.jsx';
import { hasWebGL, pickTier, readDeviceSignals, shouldLoadWorld } from '../lib/device.js';

const World = lazy(() => import('../world/World.jsx'));
import { LENGTHS, chapterStarts } from '../lib/rig.js';
import { useSmoothScroll } from '../lib/useSmoothScroll.js';
import useAmbientSound from '../lib/useAmbientSound.js';
import './App.css';

export default function App() {
  const device = useMemo(() => {
    const s = readDeviceSignals();
    return { reducedMotion: s.reducedMotion, tier: pickTier(s), world: s.width >= 768 && shouldLoadWorld({ ...s, webgl: hasWebGL() }) };
  }, []);
  const layout = useMemo(() => (window.innerWidth < 768 ? 'mobile' : 'desktop'), []);
  const starts = useMemo(() => chapterStarts(LENGTHS[layout]), [layout]);
  const story = useRef(null);
  const [ready, setReady] = useState(false);
  const [stillGone, setStillGone] = useState(false);
  const onReady = useMemo(() => () => { setReady(true); setTimeout(() => setStillGone(true), 1000); }, []);
  const chapter = useSmoothScroll(story, starts, device.reducedMotion);
  const sound = useAmbientSound();

  return (
    <>
      <OpeningScene />
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="world" aria-hidden="true">
        {!stillGone && <PhotoSky starts={starts} reducedMotion={device.reducedMotion} />}
        {device.world && (
          <Suspense fallback={null}>
            <div className={`world__3d${ready ? ' is-ready' : ''}`}>
              <World device={device} layout={layout} onReady={onReady} />
            </div>
          </Suspense>
        )}
        <div className="world__shade" />
      </div>
      <Chrome chapter={chapter} sound={sound} />
      <Chapters ref={story} />
    </>
  );
}
