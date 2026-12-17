import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError } from '../lib/api/index.js';
import { isApiError } from '../lib/api/errors.js';
import { qk } from '../lib/api/keys.js';
import { CALENDAR_ERRORS, CAL_BINDING_KEY } from '../lib/calendar.js';
import { formatDateTime } from '../lib/time.js';
import Button from '../ui/Button.jsx';
import { useT } from '../i18n/LangProvider.jsx';

/** Studio card: connect the owner's Google Calendar so Meet links can be created. Hidden for non-owners (403). */
export default function CalendarConnect() {
  const { t } = useT();
  const qc = useQueryClient();
  const [err, setErr] = useState(null);
  const q = useQuery({ queryKey: qk.calendar, queryFn: () => api.get('/auth/google/calendar'), retry: (n, e) => !(isApiError(e) && e.status === 403) && n < 2 });
  const connect = useMutation({
    mutationFn: () => api.post('/auth/google/calendar/start', { redirectPath: '/studio' }),
    onSuccess: (data) => {
      sessionStorage.setItem(CAL_BINDING_KEY, data.binding);
      window.location.assign(data.authorizationUrl);
    },
    onError: (e) => setErr(describeError(e, CALENDAR_ERRORS)),
  });
  const disconnect = useMutation({
    mutationFn: () => api.del('/auth/google/calendar'),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.calendar }),
    onError: (e) => setErr(describeError(e, CALENDAR_ERRORS)),
  });

  if (q.isPending || (q.error && isApiError(q.error) && q.error.status === 403)) return null;
  const on = q.data?.connected;
  return (
    <section className="studio-card studio-cal" aria-labelledby="cal-title">
      <div className="studio-row">
        <div>
          <h2 id="cal-title">{t('Google Calendar')}</h2>
          <p className="muted">
            {q.error ? describeError(q.error, CALENDAR_ERRORS)
              : on ? `${t('Connected')}${q.data.connectedAt ? ` · ${formatDateTime(q.data.connectedAt)}` : ''}. ${t('Meet links are created for confirmed sessions.')}`
              : t('Not connected. Connect it so each session gets a Google Meet link.')}
          </p>
          {err && <p className="sess-flag" role="alert">{err}</p>}
        </div>
        {q.error ? <Button variant="ghost" onClick={() => q.refetch()}>{t('Retry')}</Button>
          : on ? <Button variant="ghost" busy={disconnect.isPending} onClick={() => { setErr(null); disconnect.mutate(); }}>{t('Disconnect')}</Button>
          : <Button variant="primary" busy={connect.isPending} onClick={() => { setErr(null); connect.mutate(); }}>{t('Connect')}</Button>}
      </div>
    </section>
  );
}
