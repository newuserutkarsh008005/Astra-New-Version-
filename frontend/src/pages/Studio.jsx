import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Tabs from '../ui/Tabs.jsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError, useCursorList } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { CONSULT_ERRORS, joinUrl, statusLabel } from '../lib/consultation.js';
import { INTEL_POLL_MS, processingState, shouldPollIntelligence } from '../lib/intelligence.js';
import { STUDIO_ERRORS, canEnd, canStart, captureOpen, groupSessions, latestReport, reportActions, validateReport } from '../lib/studio.js';
import { formatDateTime } from '../lib/time.js';
import TranscriptCapture from '../components/TranscriptCapture.jsx';
import Insights from '../components/Insights.jsx';
import ChartPositions from '../components/ChartPositions.jsx';
import CalendarConnect from '../components/CalendarConnect.jsx';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import { FormError, TextArea, TextField } from '../ui/Field.jsx';
import { ConfirmDialog } from '../ui/Dialog.jsx';
import ReasonDialog from '../components/ReasonDialog.jsx';
import { astroBookingActions, checkPdf, localToIso } from '../lib/staffOps.js';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import './studio.css';

// Astrologer studio (integration plan phase 9A): sessions, Meet, live transcript, AI summary, client history, reports.
const ERRORS = { ...CONSULT_ERRORS, ...STUDIO_ERRORS, REPORT_ATTACHMENT: 'The attached PDF could not be delivered, so the report was not released. Re-attach it and try again.' };
const ATTACH_ERRORS = {
  ...ERRORS,
  REPORT_STATE: 'This report is already released, so the attachment can’t change. Create a new version instead.',
  SERVICE_UNAVAILABLE: 'File storage isn’t configured on the server yet.',
  BAD_REQUEST: 'That file isn’t a valid PDF under 10 MB.',
};

function useTick(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

// Opens Meet as a popup on the left half of the screen so the client's chart in Studio can sit beside it.
function openMeetBeside(url) {
  const width = Math.floor(window.screen.availWidth / 2);
  const height = window.screen.availHeight;
  const w = window.open(url, 'astra-meet', `popup,left=0,top=0,width=${width},height=${height}`);
  if (!w) window.open(url, '_blank', 'noopener');
  else w.focus();
  return !!w;
}

function SessionControls({ c, now, onMeet }) {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (step) => api.post(`/consultations/${c.id}/${step}`),
    onSuccess: (_, step) => toast.push(t(step === 'start' ? 'Session started' : 'Session ended'), { tone: 'success' }),
    onError: (e) => toast.push(t(describeError(e, ERRORS)), { tone: 'error' }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.studio }),
  });
  const url = joinUrl(c);
  const startable = canStart(c, now);
  return (
    <div className="studio-row">
      {url
        ? <Button onClick={() => { openMeetBeside(url); onMeet?.(); }}>Open Google Meet</Button>
        : <span className="muted">{t('Meeting link being prepared')}</span>}
      {c.status === 'SCHEDULED' && (
        <Button variant="ghost" onClick={() => m.mutate('start')} busy={m.isPending} disabled={!startable}>Start session</Button>
      )}
      {c.status === 'SCHEDULED' && !startable && <span className="muted">{t('Opens 10 minutes before the session')}</span>}
      {canEnd(c) && <Button variant="ghost" onClick={() => m.mutate('end')} busy={m.isPending}>End session</Button>}
    </div>
  );
}

function Intelligence({ id }) {
  const { t } = useT();
  const q = useQuery({
    queryKey: qk.intelligence(id),
    queryFn: () => api.get(`/consultations/${id}/intelligence`),
    refetchInterval: (query) => (shouldPollIntelligence(query.state.data) ? INTEL_POLL_MS : false),
  });
  if (q.isPending) return <Skeleton h="4rem" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const st = processingState(q.data);
  return (
    <div>
      <p className="muted">{t('Transcript')}: {q.data.transcriptStatus ?? '—'}</p>
      {st.text && <p className="muted">{t(st.text)}</p>}
      {q.data.summary && <p className="studio-summary">{q.data.summary.summaryText}</p>}
      <Insights items={q.data.insights} />
    </div>
  );
}

function History({ customerId }) {
  const { t } = useT();
  const q = useQuery({ queryKey: [...qk.studio, 'history', customerId], queryFn: () => api.get(`/customers/${customerId}/consultation-history`) });
  if (q.isPending) return <Skeleton h="3rem" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const tl = q.data?.timeline ?? [];
  if (!tl.length) return <p className="muted">{t('No earlier summaries for this client.')}</p>;
  return (
    <ol className="studio-history">
      {tl.map((s) => <li key={s.id}><strong>{formatDateTime(s.startsAt)}</strong><p>{s.summaryText}</p></li>)}
    </ol>
  );
}

function Reports({ id }) {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const key = qk.consultationReports(id);
  const q = useQuery({ queryKey: key, queryFn: () => api.get(`/consultations/${id}/reports`) });
  const r = latestReport(q.data);
  const [form, setForm] = useState(null);
  const [errs, setErrs] = useState({});
  useEffect(() => {
    setForm(r ? { summary: r.content?.summary ?? '', recommendations: r.content?.recommendations ?? '' } : null);
    setErrs({});
  }, [r?.id, r?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (e) => toast.push(t(describeError(e, ERRORS)), { tone: 'error' });
  const ok = (msg) => { toast.push(t(msg), { tone: 'success' }); qc.invalidateQueries({ queryKey: key }); };
  const create = useMutation({ mutationFn: () => api.post(`/consultations/${id}/reports`), onSuccess: () => ok('Draft created'), onError: fail });
  const save = useMutation({ mutationFn: (body) => api.patch(`/reports/${r.id}`, body), onSuccess: () => ok('Draft saved'), onError: fail });
  const step = useMutation({
    mutationFn: (s) => api.post(`/reports/${r.id}/${s}`),
    onSuccess: (_, s) => ok(s === 'approve' ? 'Report approved' : 'Report released to the client'),
    onError: fail,
  });

  async function download(which = 'url') {
    const w = window.open('', '_blank'); // opened synchronously so pop-up blockers allow it
    try {
      const res = await api.get(`/reports/${r.id}/download`);
      const url = res[which];
      if (!url) { w?.close(); return; }
      if (w) w.location = url; else window.location.assign(url);
    } catch (e) { w?.close(); fail(e); }
  }
  const attach = useMutation({
    mutationFn: async (file) => {
      const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      const bad = checkPdf(file.size, head);
      if (bad) throw new Error(bad);
      return api.put(`/reports/${r.id}/attachment`, file, { contentType: 'application/pdf' });
    },
    onSuccess: () => ok('PDF attached — it will be sent with the report'),
    onError: (e) => toast.push(t(isApiError(e) ? describeError(e, ATTACH_ERRORS) : e.message), { tone: 'error' }),
  });
  function onSave() {
    const v = validateReport(form);
    setErrs(v.errors);
    if (v.ok) save.mutate(v.body);
  }

  if (q.isPending) return <Skeleton h="4rem" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  if (!r) return <Button onClick={() => create.mutate()} busy={create.isPending}>Create report draft</Button>;
  const a = reportActions(r);
  return (
    <div className="studio-report">
      <div className="studio-row">
        <StatusBadge status={r.status} />
        <span className="muted">{t('Version')} {r.version}</span>
        {r.hasAttachment && <span className="badge badge--info">{t('PDF attached')}</span>}
      </div>
      {r.status !== 'RELEASED' && (
        <label className="studio-attach">
          <span className="meta">{t(r.hasAttachment ? 'Replace your PDF (optional, max 10 MB) — sent to the client together with the report on release' : 'Attach your own PDF (optional, max 10 MB) — sent to the client together with the report on release')}</span>
          <input type="file" accept="application/pdf" disabled={attach.isPending}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) attach.mutate(f); }} />
        </label>
      )}
      {form && (
        <>
          <TextArea label={t('Summary')} rows={6} value={form.summary} disabled={!a.edit} error={errs.summary && t(errs.summary)}
            onChange={(e) => setForm({ ...form, summary: e.target.value })} />
          <TextArea label={t('Recommendations')} rows={4} value={form.recommendations} disabled={!a.edit} error={errs.recommendations && t(errs.recommendations)}
            onChange={(e) => setForm({ ...form, recommendations: e.target.value })} />
        </>
      )}
      <div className="studio-row">
        {a.edit && <Button variant="ghost" onClick={onSave} busy={save.isPending}>Save draft</Button>}
        {a.approve && <Button onClick={() => step.mutate('approve')} busy={step.isPending}>Approve</Button>}
        {a.release && <Button onClick={() => step.mutate('release')} busy={step.isPending}>Release to client</Button>}
        {a.download && <Button variant="ghost" onClick={() => download('url')}>Download PDF</Button>}
        {a.download && r.hasAttachment && <Button variant="ghost" onClick={() => download('attachmentUrl')}>Download attachment</Button>}
        {r.status !== 'DRAFT' && <Button variant="ghost" onClick={() => create.mutate()} busy={create.isPending}>New version</Button>}
      </div>
    </div>
  );
}

// Reschedule proposal and cancellation for a confirmed future booking (POST /astrologer/bookings/:id/propose|cancel).
function BookingActions({ b, now }) {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState(null);
  const [when, setWhen] = useState({ date: '', time: '', reason: '' });
  const [err, setErr] = useState(null);
  const acts = astroBookingActions(b, now);
  const done = (msg) => { setMode(null); setErr(null); toast.push(t(msg), { tone: 'success' }); qc.invalidateQueries({ queryKey: qk.studio }); };
  const propose = useMutation({
    mutationFn: (body) => api.post(`/astrologer/bookings/${b.id}/propose`, body),
    onSuccess: () => done('New time proposed to the client'),
    onError: (e) => setErr(describeError(e, ERRORS)),
  });
  const cancel = useMutation({
    mutationFn: (reason) => api.post(`/astrologer/bookings/${b.id}/cancel`, reason ? { reason } : {}),
    onSuccess: () => done('Session cancelled; the client is notified'),
  });
  if (!acts.propose && !acts.cancel) return b.proposal ? <p className="muted">{t('A new time has been proposed to the client.')}</p> : null;
  const submitPropose = () => {
    const startsAt = localToIso(when.date, when.time);
    if (!startsAt || new Date(startsAt).getTime() <= Date.now()) { setErr('Pick a future date and time.'); return; }
    propose.mutate(when.reason.trim() ? { startsAt, reason: when.reason.trim() } : { startsAt });
  };
  return (
    <div className="studio-row">
      {acts.propose && <Button variant="ghost" onClick={() => { setErr(null); setMode('propose'); }}>Propose new time</Button>}
      {acts.cancel && <Button variant="danger" onClick={() => { cancel.reset(); setMode('cancel'); }}>Cancel session</Button>}
      <ConfirmDialog open={mode === 'propose'} onClose={() => setMode(null)} onConfirm={submitPropose} busy={propose.isPending}
        title="Propose a new time" confirmLabel="Send proposal">
        <TextField label={t('Date')} type="date" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} />
        <TextField label={t('Time')} type="time" value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} />
        <TextArea label={t('Note for the client (optional)')} rows={3} value={when.reason} onChange={(e) => setWhen({ ...when, reason: e.target.value })} />
        <FormError>{err && t(err)}</FormError>
      </ConfirmDialog>
      <ReasonDialog open={mode === 'cancel'} onClose={() => setMode(null)} onSubmit={(r) => cancel.mutate(r)} busy={cancel.isPending} danger required={false}
        title="Cancel this session?" label="Reason (optional)" confirmLabel="Cancel session"
        error={cancel.error && describeError(cancel.error, ERRORS)}>
        <p>{t('The client is notified and refunded according to the cancellation policy.')}</p>
      </ReasonDialog>
    </div>
  );
}

const clientChart = (b) => (
  <ChartPositions heading="Client's chart" source={{ key: [...qk.studio, 'chart', b.id], url: `/astrologer/bookings/${b.id}/chart` }} />
);

// Session desk: fills the right half of the window while Meet runs in the left-half popup.
function SessionDesk({ row, now, onClose }) {
  const { t } = useT();
  const { booking: b, consultation: c } = row;
  const live = c?.status === 'IN_PROGRESS' && captureOpen(c, now);
  const [tab, setTab] = useState('chart');
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('desk-open');
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('desk-open'); };
  }, [onClose]);
  const tabs = [
    { value: 'chart', label: 'Chart', content: clientChart(b) },
    ...(live ? [{ value: 'transcript', label: 'Transcript', content: <TranscriptCapture consultation={c} /> }] : []),
    { value: 'history', label: 'History', content: <History customerId={b.customerId} /> },
  ];
  return createPortal(
    <aside className="desk" role="dialog" aria-modal="false" aria-label={t('Session desk')}>
      <header className="desk__head">
        <div className="desk__title">
          <span className="desk__eyebrow">{t(c ? statusLabel(c.status) : 'Session')}</span>
          <strong>{formatDateTime(b.startsAt)}</strong>
          {b.serviceName && <span className="muted">{b.serviceName} · {b.serviceDurationMinutes} min</span>}
        </div>
        <Button variant="ghost" onClick={onClose}>Close desk</Button>
      </header>
      {c && <div className="desk__controls"><SessionControls c={c} now={now} /></div>}
      <div className="desk__body"><Tabs label="Session desk" tabs={tabs} value={tab} onChange={setTab} /></div>
    </aside>,
    document.querySelector('.app') || document.body, // inside .app so theme tokens apply
  );
}

function Session({ row, now }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [desk, setDesk] = useState(false);
  const { booking: b, consultation: c } = row;
  return (
    <article className="studio-card">
      <header className="studio-row">
        <div>
          <strong>{formatDateTime(b.startsAt)}</strong>
          {b.serviceName && <span className="muted"> · {b.serviceName} ({b.serviceDurationMinutes} min)</span>}
          <p className="muted">{t(c ? statusLabel(c.status) : 'Session room not created yet')}</p>
        </div>
        <StatusBadge status={b.status} />
        <Button variant="ghost" onClick={() => setDesk(true)}>Session desk</Button>
        <Button variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Close' : 'Open'}</Button>
      </header>
      {open && (
        <div className="studio-body">
          <div className="studio-main">
            <BookingActions b={b} now={now} />
            {c ? (
              <>
                <SessionControls c={c} now={now} onMeet={() => setDesk(true)} />
                {c.status === 'IN_PROGRESS' && captureOpen(c, now) && !desk && (
                  <section><h3>{t('Live transcript')}</h3><TranscriptCapture consultation={c} /></section>
                )}
                {c.status === 'ENDED' && (
                  <>
                    <section><h3>{t('AI summary')}</h3><Intelligence id={c.id} /></section>
                    <section><h3>{t('Report')}</h3><Reports id={c.id} /></section>
                  </>
                )}
              </>
            ) : <p className="muted">{t('The session room is created automatically before the slot.')}</p>}
            <section><h3>{t('Client history')}</h3><History customerId={b.customerId} /></section>
          </div>
          <div className="studio-chart">{clientChart(b)}</div>
        </div>
      )}
      {desk && <SessionDesk row={row} now={now} onClose={() => setDesk(false)} />}
    </article>
  );
}

export default function Studio() {
  const { t } = useT();
  const now = useTick();
  const bookings = useCursorList([...qk.studio, 'bookings'], '/astrologer/bookings', { limit: 50 });
  const consults = useQuery({ queryKey: [...qk.studio, 'consultations'], queryFn: () => api.get('/consultations'), refetchInterval: 60_000 });
  const loading = bookings.isPending || consults.isPending;
  const err = bookings.error || consults.error;
  const g = groupSessions(bookings.items, consults.data, now);
  const block = (title, rows, empty) => (
    <section className="studio-group">
      <h2>{t(title)}</h2>
      {rows.length ? rows.map((r) => <Session key={r.booking.id} row={r} now={now} />) : <p className="muted">{t(empty)}</p>}
    </section>
  );
  return (
    <>
      <div className="page-head">
        <div>
          <p className="crumb">{t('Astrologer')}</p>
          <h1 className="display">{t('Studio')}</h1>
          <p className="lede">{t('Your workspace for sessions, consent, transcripts and reports.')}</p>
        </div>
      </div>
      <CalendarConnect />
      {loading ? <Skeleton h="8rem" />
        : err ? <ErrorState error={err} onRetry={() => { bookings.refetch(); consults.refetch(); }} />
        : !bookings.items.length ? <EmptyState title="No sessions yet">Booked sessions will appear here.</EmptyState>
        : (
          <>
            {block('Now', g.live, 'Nothing live right now.')}
            {block('Upcoming', g.upcoming, 'No upcoming sessions.')}
            {block('Past', g.past, 'No past sessions.')}
            {bookings.hasNextPage && <Button variant="ghost" onClick={() => bookings.fetchNextPage()} busy={bookings.isFetchingNextPage}>Load more</Button>}
          </>
        )}
    </>
  );
}
