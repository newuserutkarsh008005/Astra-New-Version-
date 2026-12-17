import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { CHAPTERS } from '../lib/rig.js';
import { scroll, scrollToId } from '../lib/scroll.js';
import './Chrome.css';

/** Minimal persistent interface: sigil, Book, Menu (full-screen chapter index) and the 01–05 progress line. */
export default function Chrome({ chapter }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef(null);
  const firstLink = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.documentElement.style.overflow = 'hidden';
    scroll.lenis?.stop();
    firstLink.current?.focus();
    const btn = toggle.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = '';
      scroll.lenis?.start();
      btn?.focus();
    };
  }, [open]);

  const go = (id) => (e) => {
    e.preventDefault();
    setOpen(false);
    // Let the index close (and Lenis restart) before scrolling.
    requestAnimationFrame(() => scrollToId(id));
  };

  return (
    <>
      <header className="chrome">
        <a href="#creation" className="chrome__mark" onClick={go('creation')} aria-label="ASTRA, back to the beginning">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" /><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.8" className="fill" /></svg>
          <span>ASTRA</span>
        </a>
        <div className="chrome__right">
          <Link to="/home" className="chrome__book">Book</Link>
          <button ref={toggle} className="chrome__menu" aria-expanded={open} aria-controls="chapter-index" onClick={() => setOpen((v) => !v)}>
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
      </header>

      <nav className="rail" aria-label="Story progress">
        <ol>
          {CHAPTERS.map((c, i) => (
            <li key={c.id}>
              <a href={`#${c.id}`} onClick={go(c.id)} aria-current={i === chapter ? 'step' : undefined} aria-label={`${c.n} ${c.title}`}>
                <span className="rail__n">{c.n}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div id="chapter-index" className={`index ${open ? 'is-open' : ''}`} hidden={!open} role="dialog" aria-modal="true" aria-label="Chapters">
        <ol>
          {CHAPTERS.map((c, i) => (
            <li key={c.id}>
              <a ref={i === 0 ? firstLink : undefined} href={`#${c.id}`} onClick={go(c.id)} aria-current={i === chapter ? 'step' : undefined}>
                <span className="index__n">{c.n}</span>
                <span className="index__t">{c.title}</span>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
