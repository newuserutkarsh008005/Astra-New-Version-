import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import OpeningScene from './OpeningScene.jsx';
import useAmbientSound from '../lib/useAmbientSound.js';

// Lazy so phones, which only see the short intro, never download the 3D landing.
const App = lazy(() => import('./App.jsx'));

const KEY = 'astra.landingSeen';

function seen() {
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
}

const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

/** The landing plays once per browser session; afterwards "/" goes straight into the app. Phones get a short intro instead. */
export default function Landing() {
  const [skip] = useState(seen);
  const [phone] = useState(isPhone);
  // Start the track alongside the opening, while the 3D story downloads.
  const sound = useAmbientSound(skip || phone);
  useEffect(() => {
    try { sessionStorage.setItem(KEY, '1'); } catch { /* storage unavailable: always show */ }
  }, []);
  if (skip) return <Navigate to="/home" replace />;
  if (phone) return <OpeningScene phone />;
  return (
    <>
      <OpeningScene sound={sound} />
      <Suspense fallback={<div style={{ minHeight: '100svh', background: '#000' }} />}>
        <App sound={sound} />
      </Suspense>
    </>
  );
}
