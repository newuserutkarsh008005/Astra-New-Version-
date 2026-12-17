import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { describeError } from '../lib/api/errors.js';
import { PageLoader } from '../ui/Skeleton.jsx';
import Button from '../ui/Button.jsx';
import { CALLBACK_MESSAGES, callbackProblem } from './authErrors.js';
import './auth.css';

export default function AuthCallback() {
  const [params] = useSearchParams();
  const { completeSignIn } = useAuth();
  const navigate = useNavigate();
  const ran = useRef(false); // StrictMode runs effects twice; an OAuth code is single-use.
  const [error, setError] = useState(null);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const problem = callbackProblem(params);
    if (problem) {
      setError(CALLBACK_MESSAGES[problem.code]);
      return;
    }
    completeSignIn({ code: params.get('code'), state: params.get('state') })
      .then((to) => navigate(to, { replace: true }))
      .catch((e) => setError(e?.code && CALLBACK_MESSAGES[e.code] ? CALLBACK_MESSAGES[e.code] : describeError(e, CALLBACK_MESSAGES)));
  }, [params, completeSignIn, navigate]);

  if (!error) return <PageLoader label="Signing you in" />;
  return (
    <section className="auth-card panel" role="alert" aria-labelledby="cb-title">
      <p className="eyebrow">Sign-in</p>
      <h1 id="cb-title" className="page-title">We couldn’t sign you in</h1>
      <p className="page-lede">{error}</p>
      <Button to="/sign-in" variant="primary" className="btn--block" replace>Try again</Button>
    </section>
  );
}
