import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, describeError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { CALENDAR_ERRORS, CAL_BINDING_KEY, calendarCallbackProblem, safeStudioPath } from '../lib/calendar.js';
import { PageLoader } from '../ui/Skeleton.jsx';
import Button from '../ui/Button.jsx';
import { useToast } from '../ui/Toast.jsx';
import './auth.css';

export default function CalendarCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const ran = useRef(false); // StrictMode double-run guard: the code is single-use.
  const [error, setError] = useState(null);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const binding = sessionStorage.getItem(CAL_BINDING_KEY);
    const problem = calendarCallbackProblem(params) ?? (binding ? null : 'OAUTH_STATE_INVALID');
    if (problem) {
      sessionStorage.removeItem(CAL_BINDING_KEY);
      setError(CALENDAR_ERRORS[problem]);
      return;
    }
    api.post('/auth/google/calendar/callback', { code: params.get('code'), state: params.get('state'), binding })
      .then((res) => {
        qc.setQueryData(qk.calendar, { connected: true, scopes: res.scopes, connectedAt: res.connectedAt });
        toast.push('Google Calendar connected', { tone: 'success' });
        navigate(safeStudioPath(res.redirectPath), { replace: true });
      })
      .catch((e) => setError(describeError(e, CALENDAR_ERRORS)))
      .finally(() => sessionStorage.removeItem(CAL_BINDING_KEY));
  }, [params, navigate, qc, toast]);

  if (!error) return <PageLoader label="Connecting Google Calendar" />;
  return (
    <section className="auth-card panel" role="alert" aria-labelledby="cal-cb-title">
      <p className="eyebrow">Google Calendar</p>
      <h1 id="cal-cb-title" className="page-title">We couldn’t connect your calendar</h1>
      <p className="page-lede">{error}</p>
      <Button to="/studio" variant="primary" className="btn--block" replace>Back to Studio</Button>
    </section>
  );
}
