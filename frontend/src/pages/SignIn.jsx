import { resolveNext } from '../auth/roles.js';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { safeNext } from '../auth/safeNext.js';
import Button from '../ui/Button.jsx';
import { FormError } from '../ui/Field.jsx';
import { describeError } from '../lib/api/errors.js';
import { API_CONFIGURED } from '../config/env.js';
import './auth.css';

export const SIGN_IN_MESSAGES = {
  AUTH_NOT_CONFIGURED: 'Sign-in is not available yet. Please try again later.',
  GOOGLE_UNAVAILABLE: 'Google sign-in is not responding right now. Please try again in a moment.',
};

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  );
}

const GLYPHS = ['\u2648','\u2649','\u264A','\u264B','\u264C','\u264D','\u264E','\u264F','\u2650','\u2651','\u2652','\u2653'];
// Fixed pseudo-random star positions (deterministic, so no layout shift between renders).
const STARS = Array.from({ length: 46 }, (_, i) => ({
  x: (i * 73.13) % 400, y: (i * 151.7 + 37) % 500, r: 0.5 + ((i * 7) % 5) * 0.25, d: (i % 9) * 0.6,
}));

function SignInOrrery() {
  return (
    <div className="signin-orrery" aria-hidden="true">
      <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="orr-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" className="orr-g0" />
            <stop offset="35%" className="orr-g1" />
            <stop offset="100%" className="orr-g2" />
          </radialGradient>
        </defs>
        <g className="orr-stars">
          {STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} style={{ animationDelay: `${s.d}s` }} />)}
        </g>
        <g transform="translate(200 250)">
          <circle r="70" fill="url(#orr-glow)" className="orr-sun" />
          <circle r="9" className="orr-core" />
          <g className="orr-ring orr-ring--zodiac">
            <circle r="168" className="orr-line" />
            <circle r="146" className="orr-line orr-line--dash" />
            {GLYPHS.map((g, i) => {
              const a = (i * 30 - 90) * Math.PI / 180;
              return (
                <g key={g}>
                  <line x1={Math.cos(a) * 146} y1={Math.sin(a) * 146} x2={Math.cos(a) * 168} y2={Math.sin(a) * 168} className="orr-line" />
                  <text x={Math.cos(a + Math.PI / 12) * 157} y={Math.sin(a + Math.PI / 12) * 157} className="orr-glyph">{g}</text>
                </g>
              );
            })}
          </g>
          <g className="orr-ring orr-ring--a"><circle r="54" className="orr-line orr-line--faint" /><circle cx="54" r="3.5" className="orr-planet" /></g>
          <g className="orr-ring orr-ring--b"><circle r="88" className="orr-line orr-line--faint" /><circle cx="-88" r="5" className="orr-planet orr-planet--blue" /></g>
          <g className="orr-ring orr-ring--c"><circle r="120" className="orr-line orr-line--faint" /><circle cy="120" r="4" className="orr-planet" /><circle cy="132" r="1.6" className="orr-planet orr-planet--moon" /></g>
        </g>
      </svg>
      <p className="signin-orrery-cap">Your sky, mapped</p>
    </div>
  );
}

export default function SignIn() {
  const { status, user, startSignIn } = useAuth();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (status === 'signedIn') return <Navigate to={resolveNext(user, next)} replace />;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await startSignIn(next); // navigates away on success
    } catch (e) {
      setError({ message: describeError(e, SIGN_IN_MESSAGES) });
      setBusy(false);
    }
  };

  return (
    <div className="signin">
    <SignInOrrery />
    <section className="auth-card panel" aria-labelledby="signin-title">
      <p className="eyebrow">Welcome</p>
      <h1 id="signin-title" className="page-title">Sign in to ASTRA</h1>
      <p className="page-lede">Your birth charts, consultations and reports stay with your account. We use Google so there is no password to remember.</p>
      <FormError>{error?.message}</FormError>
      {!API_CONFIGURED && <FormError>This build is not connected to the ASTRA service. Set VITE_API_ORIGIN and rebuild.</FormError>}
      <Button variant="primary" className="btn--block auth-google" onClick={go} busy={busy} disabled={!API_CONFIGURED}>
        <GoogleGlyph /> Continue with Google
      </Button>
      <p className="auth-fine">By continuing you agree that ASTRA may use your Google name, email and photo to create your account.</p>
    </section>
    </div>
  );
}
