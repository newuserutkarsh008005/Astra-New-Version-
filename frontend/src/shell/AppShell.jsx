import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { Drawer } from '../ui/Dialog.jsx';
import Button from '../ui/Button.jsx';
import { visibleNav } from './nav.js';
import '../ui/ui.css';
import './shell.css';

function Wordmark() {
  return (
    <Link to="/" className="shell__mark" aria-label="ASTRA — back to the beginning">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" className="fill" /></svg>
      ASTRA
    </Link>
  );
}

function Initials({ user }) {
  const name = user?.displayName || user?.email || '';
  if (user?.avatarUrl) return <img className="shell__avatar" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />;
  return <span className="shell__avatar" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '·'}</span>;
}

export default function AppShell() {
  const { status, user, signOut } = useAuth();
  const [menu, setMenu] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const loc = useLocation();
  const main = useRef(null);
  const items = visibleNav();

  // Close the drawer on navigation and move focus to the new page's content.
  useEffect(() => {
    setMenu(false);
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  const onSignOut = async () => {
    setLeaving(true);
    await signOut();
    setLeaving(false);
  };
  const signedIn = status === 'signedIn';

  const links = items.map((i) => (
    <NavLink key={i.to} to={i.to} className="shell__link">{i.label}</NavLink>
  ));

  return (
    <div className="app shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="shell__sky" aria-hidden="true" />
      <header className="shell__bar">
        <Wordmark />
        {signedIn && <nav className="shell__nav" aria-label="Main">{links}</nav>}
        <div className="shell__end">
          {signedIn ? (
            <>
              <span className="shell__who"><Initials user={user} /><span className="shell__name">{user?.displayName}</span></span>
              <Button variant="ghost" size="sm" className="shell__out" onClick={onSignOut} busy={leaving}>Sign out</Button>
              <button type="button" className="icon-btn shell__burger" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16" /></svg>
              </button>
            </>
          ) : null}
        </div>
      </header>

      <main id="main" ref={main} tabIndex={-1} className="shell__main">
        <div key={loc.pathname} className="shell__page"><Outlet /></div>
      </main>

      <footer className="shell__foot">
        <span>ASTRA · Guidance written in the stars</span>
        <span>Times shown in your local time zone.</span>
      </footer>

      {signedIn && (
        <Drawer open={menu} onClose={() => setMenu(false)} title="Menu">
          <div className="shell__drawer">
            <span className="shell__who"><Initials user={user} /><span>{user?.displayName}<br /><small>{user?.email}</small></span></span>
            <nav aria-label="Main (mobile)" className="shell__dnav">{links}</nav>
            <Button variant="secondary" className="btn--block" onClick={onSignOut} busy={leaving}>Sign out</Button>
          </div>
        </Drawer>
      )}
    </div>
  );
}
