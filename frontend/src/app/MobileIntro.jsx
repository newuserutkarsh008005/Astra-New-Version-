import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import './MobileIntro.css';

const LETTERS = ['A', 'S', 'T', 'R', 'A'];

/**
 * Phones skip the scroll landing: a short ASTRA opening (≈2.6s, CSS only),
 * then straight into the app. Tap to skip; reduced motion shortens it.
 */
export default function MobileIntro() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setDone(true), reduced ? 900 : 2600);
    return () => clearTimeout(t);
  }, []);
  if (done) return <Navigate to="/home" replace />;
  return (
    <main className="mi" onClick={() => setDone(true)} aria-label="ASTRA">
      <div className="mi__glow" aria-hidden="true" />
      <h1 className="mi__word" aria-label="ASTRA">
        {LETTERS.map((l, i) => <span key={i} style={{ '--i': i }} aria-hidden="true">{l}</span>)}
      </h1>
      <p className="mi__tag">Your sky. Your story.</p>
    </main>
  );
}
