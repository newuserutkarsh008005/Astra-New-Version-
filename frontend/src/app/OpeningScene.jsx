import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import './OpeningScene.css';

const motion = '(prefers-reduced-motion: no-preference)';

// Phones continue into the app. On laptops the story loads behind the sunrise.
export default function OpeningScene({ phone = false, sound }) {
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
      {sound?.available && (
        <button type="button" className="opening-scene__sound" data-sound-toggle onClick={sound.toggle}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M3 9h4l5-4v14l-5-4H3z" />
            <path d={sound.enabled ? 'M16 8q4 4 0 8M19 5q7 7 0 14' : 'm16 9 6 6m0-6-6 6'} />
          </svg>
          {sound.enabled ? 'Mute sound' : 'Play sound'}
        </button>
      )}
      <button type="button" className="opening-scene__skip" onClick={() => setPlaying(false)}>
        Skip intro
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="m3 3 6 5-6 5M12 3v10" />
        </svg>
      </button>
    </div>
  );
}
