import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { API_ORIGIN } from '../config/env.js';
import { ADMIN_ERRORS, formatBytes, formatUptime, jobsSummary, overviewTotals, rangePreset, systemState } from '../lib/staffOps.js';
import { formatPaise } from '../lib/money.js';
import { formatDateTime, formatRelative } from '../lib/time.js';
import Button from '../ui/Button.jsx';
import { ConfirmDialog } from '../ui/Dialog.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import Tabs from '../ui/Tabs.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import './admin/admin.css';

const RANGES = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }];
const REFRESH_MS = 30_000;
const sumBy = (rows, status) => rows.filter((u) => u.status === status).reduce((n, u) => n + u.count, 0);

async function probe(path) {
  try {
    const res = await fetch(`${API_ORIGIN}${path}`, { cache: 'no-store' });
    return { ok: res.ok, body: await res.json().catch(() => null) };
  } catch {
    return { ok: false, body: null };
  }
}

// Admin overview: business analytics, live site health, background queues and maintenance.
export default function Admin() {
  const { t } = useT();
  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Administration')}</p>
        <h1 className="display">{t('Overview')}</h1>
        <p className="lede">{t('How ASTRA is doing: bookings, revenue, site health and background work.')}</p>
      </div></div>
      <Analytics />
      <SystemHealth />
      <Jobs />
    </>
  );
}

function Stat({ label, value, hint }) {
  const { t } = useT();
  return (
    <div className="admin-stat">
      <span className="admin-stat__label">{t(label)}</span>
      <span className="admin-stat__value">{value}</span>
      {hint && <span className="muted">{hint}</span>}
    </div>
  );
}

function Analytics() {
  const { t } = useT();
  const [days, setDays] = useState('30');
  const { from, to } = rangePreset(Number(days));
  const q = useQuery({ queryKey: qk.adminAnalytics(from, to), queryFn: () => api.get('/admin/analytics/overview', { query: { from, to } }) });
  const s = overviewTotals(q.data);
  const cur = q.data?.currency ?? 'INR';
  return (
    <section className="studio-card admin-section">
      <div className="admin-row admin-row--between">
        <h2>{t('Business')}</h2>
        <Tabs label="Range" tabs={RANGES} value={days} onChange={setDays} />
      </div>
      {q.isPending ? <Skeleton h="7rem" /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
        <div className="admin-grid">
          <Stat label="Bookings" value={s.total} hint={`${s.upcoming} ${t('upcoming')}`} />
          <Stat label="Completed" value={s.completed} />
          <Stat label="Cancelled" value={s.cancelled} />
          <Stat label="Net revenue" value={formatPaise(s.net, cur)} hint={`${s.payments} ${t('payments')}`} />
          <Stat label="Refunded" value={formatPaise(s.refunded, cur)} />
          <Stat label="Reviews" value={s.reviews} hint={s.rating != null ? `★ ${Number(s.rating).toFixed(1)}` : null} />
        </div>
      )}
    </section>
  );
}

function SystemHealth() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const health = useQuery({ queryKey: ['admin', 'probe', 'health'], queryFn: () => probe('/health'), refetchInterval: REFRESH_MS });
  const ready = useQuery({ queryKey: ['admin', 'probe', 'ready'], queryFn: () => probe('/ready'), refetchInterval: REFRESH_MS });
  const metrics = useQuery({ queryKey: ['admin', 'system', 'metrics'], queryFn: () => api.get('/admin/system/metrics'), refetchInterval: REFRESH_MS });
  const run = useMutation({
    mutationFn: () => api.post('/admin/system/maintenance', {}),
    onSuccess: () => { setConfirm(false); toast.push(t('Maintenance finished'), { tone: 'success' }); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  const st = systemState(health.data ?? null, ready.data ?? null);
  const m = metrics.data;
  const dot = (state) => <span className={`admin-dot admin-dot--${state === 'up' ? 'up' : state === 'down' ? 'down' : 'wait'}`} aria-hidden />;

  return (
    <section className="studio-card admin-section">
      <div className="admin-row admin-row--between">
        <h2>{t('Site health')}</h2>
        <Button variant="secondary" onClick={() => { run.reset(); setConfirm(true); }}>Run maintenance</Button>
      </div>
      <div className="admin-grid">
        <Stat label="API" value={<>{dot(st.api)} {t(st.api)}</>} hint={`${t('Uptime')} ${formatUptime(m?.uptimeSeconds ?? st.uptimeSeconds)}`} />
        <Stat label="Database" value={<>{dot(st.database)} {t(st.database)}</>} hint={m?.database ? `${m.database.latencyMs} ms` : null} />
        <Stat label="Memory" value={formatBytes(m?.memory?.rssBytes)} hint={m ? `${t('Heap')} ${formatBytes(m.memory.heapUsedBytes)}` : null} />
        <Stat label="Active accounts" value={m ? sumBy(m.users, 'ACTIVE') : '—'} hint={m ? `${sumBy(m.users, 'SUSPENDED')} ${t('suspended')}` : null} />
      </div>
      {metrics.error && <ErrorState error={metrics.error} onRetry={metrics.refetch} title="Metrics unavailable" />}
      {m?.at && <p className="muted">{t('Checked')} {formatRelative(m.at)} · {t('refreshes every 30 s')}</p>}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => run.mutate()} busy={run.isPending}
        title="Run maintenance now?" confirmLabel="Run">
        <p>{t('Runs the same upkeep tasks as the scheduled job. It is safe to run more than once and every run is recorded in the audit log.')}</p>
        {run.error && <p className="form-error">{t(describeError(run.error, ADMIN_ERRORS))}</p>}
      </ConfirmDialog>
    </section>
  );
}

function Jobs() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin', 'system', 'jobs'], queryFn: () => api.get('/admin/system/jobs'), refetchInterval: REFRESH_MS });
  const retry = useMutation({
    mutationFn: (consultationId) => api.post(`/admin/consultations/${consultationId}/ai/retry`, {}),
    onSuccess: () => toast.push(t('AI report queued again'), { tone: 'success' }),
    onError: (e) => toast.push(t(describeError(e, ADMIN_ERRORS)), { tone: 'danger' }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin', 'system', 'jobs'] }),
  });
  const sum = jobsSummary(q.data);
  const aiFailures = q.data?.aiJobs?.recentFailures ?? [];
  const otherFailures = [
    ...(q.data?.outbox?.recentFailures ?? []).map((f) => ({ ...f, kind: f.eventType, error: f.lastError })),
    ...(q.data?.notificationDeliveries?.recentFailures ?? []).map((f) => ({ ...f, kind: `${f.channel} · ${f.templateKey}`, error: f.lastError })),
  ];

  return (
    <section className="studio-card admin-section">
      <h2>{t('Background work')}</h2>
      {q.isPending ? <Skeleton h="6rem" /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
        <>
          <div className="admin-grid">
            {sum.queues.map((x) => (
              <Stat key={x.name} label={x.name} value={x.failed ? `${x.failed} ${t('failed')}` : t('Healthy')} hint={`${x.pending} ${t('waiting')}`} />
            ))}
          </div>
          {aiFailures.length > 0 && (
            <>
              <h3>{t('Failed AI reports')}</h3>
              <ul className="admin-list">
                {aiFailures.map((f) => (
                  <li key={f.id} className="admin-item">
                    <div className="admin-item__main">
                      <strong>#{String(f.consultationId).slice(0, 8)}</strong>
                      <span className="muted">{f.failureReason ?? t('Unknown error')} · {t('attempts')} {f.attempts} · {formatDateTime(f.createdAt)}</span>
                    </div>
                    <Button variant="ghost" busy={retry.isPending && retry.variables === f.consultationId} onClick={() => retry.mutate(f.consultationId)}>Retry</Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {otherFailures.length > 0 && (
            <>
              <h3>{t('Other failures')}</h3>
              <ul className="admin-list">
                {otherFailures.map((f) => (
                  <li key={f.id} className="admin-item">
                    <div className="admin-item__main">
                      <strong>{f.kind}</strong>
                      <span className="muted">{f.error ?? t('Unknown error')} · {t('attempts')} {f.attempts} · {formatDateTime(f.createdAt)}</span>
                    </div>
                    <StatusBadge status="FAILED" label={t('failed')} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
