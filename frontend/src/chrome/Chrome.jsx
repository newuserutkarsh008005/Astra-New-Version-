import { Link } from 'react-router-dom';
import { scrollToId } from '../lib/scroll.js';
import './Chrome.css';

/** Minimal persistent interface: sigil and Book. Transparent at all scroll positions. */
export default function Chrome({ sound }) {
  const toTop = (e) => {
    e.preventDefault();
    scrollToId('creation');
  };

  return (
    <header className="chrome">
      <a href="#creation" className="chrome__mark" onClick={toTop} aria-label="ASTRA, back to the beginning">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" /><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.8" className="fill" /></svg>
        <span>ASTRA</span>
      </a>
      <div className="chrome__right">
        {sound?.available && (
          <button type="button" data-sound-toggle className={`chrome__sound${sound.enabled ? ' is-on' : ''}`} onClick={sound.toggle}
            aria-pressed={sound.enabled} aria-label={sound.enabled ? 'Mute ambient music' : 'Play ambient music'}>
            <span /><span /><span /><span />
            {!sound.enabled && <em className="chrome__sound-hint">Sound</em>}
          </button>
        )}
        <Link to="/home" className="chrome__book">Book</Link>
      </div>
    </header>
  );
}
