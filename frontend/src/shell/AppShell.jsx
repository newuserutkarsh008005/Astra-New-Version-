import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { landingFor } from '../auth/roles.js';
import { Icon, StarMark } from '../ui/Icon.jsx';
import { navForArea } from './nav.js';
import { useTheme } from './theme.js';
import { LangProvider, useT } from '../i18n/LangProvider.jsx';
import { LANGS } from '../i18n/dict.js';
import { useNotifications } from '../lib/useNotifications.js';
import { unreadCount } from '../lib/postSession.js';
import '../ui/ui.css';
import './celestial.css';
import './shell.css';
import './themes.css';
import './themes-depth.css';

function initialsOf(user) {
  const name = (user?.displayName || user?.email || '').trim();
  if (!name) return '·';
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const EXTRA_PLACES = ['/account', '/notifications'];
const AREA_PLACE = { studio: '/studio', admin: '/admin' };

// Mono "you are here" label for the top bar, e.g. Observatory / Sessions.
function locationOf(pathname, items, area, t) {
  // Most specific match wins, so /admin/bookings is "Bookings", not "Overview".
  const hit = items
    .filter((i) => pathname === i.to || pathname.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (hit) return t(`nav.${hit.to}`, null, hit.short);
  const extra = EXTRA_PLACES.find((p) => pathname.startsWith(p));
  return t(`nav.${extra || AREA_PLACE[area] || '/home'}`);
}

function LangSwitch() {
  const { lang, setLang, t } = useT();
  return (
    <select className="lang-sel" value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('shell.language')} title={t('shell.language')}>
      {LANGS.map((l) => <option key={l.key} value={l.key} lang={l.html}>{l.short}</option>)}
    </select>
  );
}

function Brand({ to }) {
  return (
    <Link to={to} className="brand brand-link" aria-label="ASTRA home">
      <StarMark /><span>ASTRA</span>
    </Link>
  );
}

function ThemeToggle({ theme, onToggle }) {
  const { t } = useT();
  const dark = theme === 'dark';
  const label = t(dark ? 'shell.toDawn' : 'shell.toNight');
  return (
    <button type="button" className="theme-tog" onClick={onToggle} aria-label={label} title={label}>
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}

function MoreSheet({ user, switches, onClose, onSignOut }) {
  const first = useRef(null);
  const { t } = useT();
  useEffect(() => {
    first.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="scrim sheet-scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={t('shell.more')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" aria-hidden="true" />
        <p className="sheet-who">{user?.displayName || t('shell.signedIn')}{user?.email && <small>{user.email}</small>}</p>
        {switches.map((a, n) => (
          <Link key={a.key} ref={n === 0 ? first : undefined} to={a.to} className="sheet-btn"><Icon name={a.icon} size={20} />{t(`area.${a.key}`, null, a.label)}</Link>
        ))}
        <Link ref={switches.length ? undefined : first} to="/account" className="sheet-btn" onClick={onClose}><Icon name="user" size={20} />{t('nav./account')}</Link>
        <button type="button" className="sheet-btn" onClick={onSignOut}><Icon name="out" size={20} />{t('shell.signOut')}</button>
        <button type="button" className="sheet-btn" onClick={onClose}><Icon name="x" size={20} />{t('shell.close')}</button>
      </div>
    </div>
  );
}

export default function AppShell() {
  return <LangProvider><Shell /></LangProvider>;
}

function Shell() {
  const { t, html } = useT();
  const { status, user, signOut } = useAuth();
  const loc = useLocation();
  const main = useRef(null);
  const [more, setMore] = useState(false);
  const signedIn = status === 'signedIn';
  const { area, items, switches } = navForArea(loc.pathname, user);
  const notifs = useNotifications(signedIn);
  const homeTo = items[0]?.to || landingFor(user);
  const { theme, toggle } = useTheme();
  const tog = <><LangSwitch /><ThemeToggle theme={theme} onToggle={toggle} /></>;

  // Close the sheet on navigation and move focus to the new page's content.
  useEffect(() => {
    setMore(false);
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  const skip = <a className="skip-link" href="#main">{t('shell.skip')}</a>;

  if (!signedIn) {
    return (
      <div className="app" data-theme={theme} lang={html}>
        {skip}
        <div className="solo">
          <header className="solo-top"><Brand to="/" />{tog}</header>
          <main id="main" ref={main} tabIndex={-1} className="solo-main">
            <div key={loc.pathname} className="page-in"><Outlet /></div>
          </main>
        </div>
      </div>
    );
  }
  const ini = initialsOf(user);
  const unread = unreadCount(notifs.data);
  const bell = (
    <Link to="/notifications" className="bell" aria-label={unread ? t('shell.unread', { n: unread }) : t('shell.notifications')} title={t('shell.notifications')}>
      <Icon name="bell" />{unread > 0 && <span className="bell-n" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
  return (
    <div className="app" data-area={area} data-theme={theme} lang={html}>
      {skip}
      <header className="mtop">
        <Brand to={homeTo} />
        {tog}
        {bell}
        <span className="mono-disc" aria-hidden="true">{ini}</span>
      </header>
      <div className="shell">
        <header className="top">
          <div className="top-in">
            <Brand to={homeTo} />
            <nav aria-label="Main" className="top-nav">
              <ul>
                {items.map((i) => (
                  <li key={i.to}>
                    <NavLink to={i.to} end={i.end} className="top-a" title={i.label}>{t(`nav.${i.to}`, null, i.short)}</NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="top-end">
              {switches.length > 0 && (
                <ul className="top-areas" aria-label="Switch area">
                  {switches.map((a) => <li key={a.key}><Link to={a.to} className="top-switch">{t(`area.${a.key}`, null, a.label)}</Link></li>)}
                </ul>
              )}
              {tog}
              {bell}
              <Link to="/account" className="top-who" title={t('shell.account')} aria-label={`${t('shell.account')}: ${user?.displayName || user?.email || ''}`}>
                <span className="mono-disc" aria-hidden="true">{ini}</span>
              </Link>
              <button type="button" className="top-out" onClick={signOut}>{t('shell.signOut')}</button>
            </div>
          </div>
          <div className="top-loc" aria-hidden="true">
            <span>{t('shell.observatory')} <i>/</i> {locationOf(loc.pathname, items, area, t)}</span>
            <span>{new Date().toLocaleDateString(html === 'hi' ? 'hi-IN' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
          </div>
        </header>
        <main id="main" ref={main} tabIndex={-1} className="main">
          <div className="wrap">
            <div key={loc.pathname} className="page-in"><Outlet /></div>
          </div>
        </main>
      </div>
      <nav className="bnav" aria-label="Main">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end}><Icon name={i.icon} size={22} /><span>{t(`nav.${i.to}`, null, i.short)}</span></NavLink>
        ))}
        <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more}>
          <Icon name="more" size={22} /><span>{t('shell.more')}</span>
        </button>
      </nav>
      {more && <MoreSheet user={user} switches={switches} onClose={() => setMore(false)} onSignOut={signOut} />}
    </div>
  );
}
