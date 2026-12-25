import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import './OpeningScene.css';

const motion = '(prefers-reduced-motion: no-preference)';

// Phones continue into the app. On laptops the story loads behind the sunrise.
export default function OpeningScene({ phone = false }) {
  const screens = phone ? motion : `(min-width: 1024px) and ${motion}`;
  const [playing, setPlaying] = useState(() =>
    window.matchMedia(screens).matches && (phone || (!window.location.hash && window.scrollY === 0))
  );

  useEffect(() => {
    if (!playing) return;
    const media = window.matchMedia(screens);
    const finish = () => setPlaying(false);
    // Keep navigation working even if the browser suppresses animation events.
    const fallback = window.setTimeout(finish, 4100);
    const onKey = (event) => {
      if (event.key === 'Escape') finish();
    };
    const onFocus = (event) => {
      if (!event.target.closest('.opening-scene')) finish();
    };
    media.addEventListener('change', finish);
    window.addEventListener('scroll', finish);
    window.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      window.clearTimeout(fallback);
      media.removeEventListener('change', finish);
      window.removeEventListener('scroll', finish);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    };
  }, [playing, screens]);

  if (!playing) return phone ? <Navigate to="/home" replace /> : null;
  return (
    <div
      className="opening-scene"
      onClick={phone ? () => setPlaying(false) : undefined}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setPlaying(false);
      }}
    >
      <div className="opening-scene__sky" aria-hidden="true" />
      <div className="opening-scene__horizon" aria-hidden="true" />
      <div className="opening-scene__title" aria-hidden={!phone}>
        <div className="opening-scene__word">ASTRA</div>
        <div className="opening-scene__tag">Your sky. Your story.</div>
      </div>
      <button type="button" className="opening-scene__skip" onClick={() => setPlaying(false)}>
        Skip intro
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="m3 3 6 5-6 5M12 3v10" />
        </svg>
      </button>
    </div>
  );
}
