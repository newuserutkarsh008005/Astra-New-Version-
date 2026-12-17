import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import SummaryPanel from './SummaryPanel.jsx';
import ReportsList from './ReportsList.jsx';
import { CONSENT_SCOPES, CONSULT_ERRORS, POLL_MS, consentBody, consentLocked, effectiveConsent, findByBooking, joinUrl, shouldPoll, statusLabel } from '../lib/consultation.js';
import { CONSENT_APPROVED, DEV_CONSENT, CONSENT_TEXT, CONSENT_TEXT_VERSION, canSubmitConsent } from '../config/consent.js';
import { formatTime } from '../lib/time.js';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError } from '../ui/Field.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useT } from '../i18n/LangProvider.jsx';

const SCOPE_LABEL = {
  TRANSCRIPTION: CONSENT_TEXT.allowLabel,
  AI_PROCESSING: 'I agree to AI processing of the transcript to prepare a written summary',
};

function Consent({ c }) {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const [lockedByServer, setLockedByServer] = useState(false);
  const q = useQuery({ queryKey: qk.consent(c.id), queryFn: () => api.get(`/consultations/${c.id}/consent`) });
  const m = useMutation({
    mutationFn: ({ scope, allow }) => api.put(`/consultations/${c.id}/consent`, consentBody(scope, allow)),
    onSuccess: () => toast.push(t('Consent updated'), { tone: 'success' }),
    onError: (e) => { if (isApiError(e) && e.code === 'CONSENT_LOCKED') setLockedByServer(true); },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.consent(c.id) }),
  });
  const started = consentLocked(c.startsAt);
  const submittable = canSubmitConsent();

  return (
    <div className="consult-consent">
      <h3>{CONSENT_TEXT.title}</h3>
      {DEV_CONSENT && <p className="sess-flag" role="note">Local test mode: draft consent is saved as "consent-v1-dev".</p>}
      {!CONSENT_APPROVED && !DEV_CONSENT && <p className="sess-flag" role="note">{t("Draft wording, pending approval. Consent can't be submitted yet.")}</p>}
      {CONSENT_TEXT.body.map((p) => <p key={p} className="muted">{p}</p>)}
      <p className="meta">{t('Text version {v}', { v: CONSENT_TEXT_VERSION })}</p>
      {q.isPending ? <Skeleton h="60px" />
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your consent" />
        : CONSENT_SCOPES.map((scope) => {
          const on = effectiveConsent(q.data, scope);
          // Granting is always allowed; withdrawing is refused once the session starts.
          const locked = on && (started || lockedByServer);
          return (
            <label key={scope} className="consult-toggle">
              <input type="checkbox" checked={on}
                disabled={!submittable || locked || m.isPending}
                onChange={(e) => m.mutate({ scope, allow: e.target.checked })} />
              <span>{SCOPE_LABEL[scope]}</span>
              {locked && <span className="meta"> {t("(can't be withdrawn after the session starts)")}</span>}
            </label>
          );
        })}
      {m.error && <FormError>{describeError(m.error, CONSULT_ERRORS)}</FormError>}
    </div>
  );
}

export default function ConsultationPanel({ bookingId, startsAt, tz }) {
  const { t, tx } = useT();
  const q = useQuery({
    queryKey: qk.consultations,
    queryFn: () => api.get('/consultations'),
    refetchInterval: (query) => (shouldPoll(findByBooking(query.state.data, bookingId), startsAt) ? POLL_MS : false),
  });

  let body;
  if (q.isPending) body = <Skeleton h="80px" />;
  else if (q.isError) body = <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your consultation" />;
  else {
    const c = findByBooking(q.data, bookingId);
    if (!c) body = <p className="muted" role="status">{t('Preparing your session (can take a few minutes).')}</p>;
    else {
      const url = joinUrl(c);
      body = (
        <>
          <p className="meta" role="status">{t('Status')}: {tx(statusLabel(c.status))}
            {c.startedAt && <> · {t('started')} {formatTime(c.startedAt, { timeZone: tz })}</>}
            {c.endedAt && <> · {t('ended')} {formatTime(c.endedAt, { timeZone: tz })}</>}
            {c.transcriptStatus && <> · {t('transcript')} {tx(statusLabel(c.transcriptStatus))}</>}</p>
          {c.status !== 'ENDED' && (url
            ? <a className="btn btn--primary" href={url} target="_blank" rel="noopener noreferrer"><Icon name="video" size={16} /> {t('Join Google Meet')}</a>
            : <p className="muted">{t('Meeting link being prepared.')}</p>)}
          <Consent c={c} />
          {c.status === 'ENDED' && <ReportsList consultationId={c.id} />}
          {c.status === 'ENDED' && <SummaryPanel consultationId={c.id} />}
        </>
      );
    }
  }
  return <section className="sec consult"><h2>{t('Your consultation')}</h2>{body}</section>;
}
