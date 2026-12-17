import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, isApiError, useRetryAfter } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { formatPaise } from '../lib/money.js';
import { formatDate, formatDateTime, formatTime } from '../lib/time.js';
import {
  SESSION_ERRORS, bookingWindow, canCancel, hasOpenProposal, isLapsedHold, isLiveHold, openSlotsByDate, refundEstimate, rescheduleBlock,
} from '../lib/booking.js';
import { useT } from '../i18n/LangProvider.jsx';
import Button from '../ui/Button.jsx';
import Dialog, { ConfirmDialog } from '../ui/Dialog.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError, TextArea } from '../ui/Field.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import SlotPicker from '../components/SlotPicker.jsx';
import ConsultationPanel from '../components/ConsultationPanel.jsx';
import ReviewForm from '../components/ReviewForm.jsx';
import { SessionFlag } from './Sessions.jsx';
import './sessions.css';

const BLOCK_COPY = {
  status: 'Only confirmed sessions can be rescheduled.',
  proposal: 'Your astrologer has proposed a new time. Accept or decline it first.',
  limit: 'You have already used your one free reschedule for this session.',
  late: 'Reschedules must be made at least {h} hours before the session starts.',
};

const when = (iso, tz) => `${formatDate(iso, { timeZone: tz })}, ${formatTime(iso, { timeZone: tz })}`;
const snapshotName = (s) => (s && typeof s === 'object' ? [s.label, s.fullName].find((v) => typeof v === 'string' && v.trim()) : null);

function useAction(id, path, done) {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useT();
  return useMutation({
    mutationFn: (body) => api.post(`/bookings/${id}/${path}`, body),
    onSuccess: () => { toast.push(t(done), { tone: 'success' }); },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: qk.bookings });
      qc.invalidateQueries({ queryKey: ['availability'] });
      qc.invalidateQueries({ queryKey: qk.consultations });
    },
  });
}

function ActionError({ error }) {
  const { waiting, seconds } = useRetryAfter(error);
  const { t } = useT();
  if (!error) return null;
  if (waiting) return <FormError>{t('Too many attempts. Try again in {seconds}s.', { seconds })}</FormError>;
  return <FormError>{t(describeError(error, SESSION_ERRORS))}</FormError>;
}

function RescheduleDialog({ open, onClose, booking, cfg, tz }) {
  const [pick, setPick] = useState(null);
  const { t } = useT();
  const slots = useQuery({ queryKey: qk.slots('window', ''), queryFn: () => api.get('/availability/slots'), enabled: open });
  const win = useMemo(() => bookingWindow(cfg), [cfg]);
  const map = useMemo(() => openSlotsByDate(slots.data ?? []), [slots.data]);
  const m = useAction(booking.id, 'reschedule', 'Session rescheduled');
  const close = () => { if (!m.isPending) { setPick(null); m.reset(); onClose(); } };
  return (
    <Dialog open={open} onClose={close} title="Choose a new time" actions={<>
      <Button variant="ghost" onClick={close} disabled={m.isPending}>Keep current time</Button>
      <Button variant="primary" disabled={!pick} busy={m.isPending}
        onClick={() => m.mutate({ startsAt: pick.startsAt }, { onSuccess: () => { setPick(null); onClose(); } })}>Move session</Button>
    </>}>
      <p className="muted">{t('Currently {when}. You get one free reschedule; times are shown in {tz}.', { when: when(booking.startsAt, tz), tz })}</p>
      {slots.isPending ? <Skeleton h="240px" />
        : slots.isError ? <ErrorState error={slots.error} onRetry={() => slots.refetch()} title="Couldn't load open times" />
        : map.size === 0 ? <EmptyState title="No open times" as="h3">{t('There are no open slots in the booking window right now.')}</EmptyState>
        : <SlotPicker open={map} win={win} tz={tz} value={pick} onChange={setPick} exclude={booking.startsAt} />}
      {pick && <p className="meta">{t('New time: {when}', { when: when(pick.startsAt, tz) })}</p>}
      <ActionError error={m.error} />
    </Dialog>
  );
}

export default function SessionDetail() {
  const { bookingId } = useParams();
  const { t } = useT();
  const [dlg, setDlg] = useState(null);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: qk.booking(bookingId), queryFn: () => api.get(`/bookings/${bookingId}`) });
  const config = useQuery({ queryKey: qk.availabilityConfig, queryFn: () => api.get('/availability/config') });
  const cancel = useAction(bookingId, 'cancel', 'Session cancelled');
  const accept = useAction(bookingId, 'proposal/accept', 'New time accepted');
  const decline = useAction(bookingId, 'proposal/decline', 'Proposal declined');
  const closeDlg = () => { setDlg(null); cancel.reset(); accept.reset(); decline.reset(); };

  const back = <Link className="crumb" to="/sessions"><Icon name="l" size={14} /> {t('All sessions')}</Link>;
  if (q.isPending || config.isPending) return <>{back}<Skeleton h="48px" /><Skeleton h="220px" /></>;
  if (q.isError) {
    if (isApiError(q.error) && (q.error.status === 404 || q.error.status === 403)) {
      return <>{back}<EmptyState title="Session not found" action={<Button to="/sessions">Back to sessions</Button>}>{t("This booking doesn't exist or isn't yours.")}</EmptyState></>;
    }
    return <>{back}<ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load this session" /></>;
  }
  if (config.isError) return <>{back}<ErrorState error={config.error} onRetry={() => config.refetch()} title="Couldn't load session settings" /></>;

  const b = q.data;
  const cfg = config.data;
  const tz = cfg.timezone;
  const block = rescheduleBlock(b, cfg.rescheduleMinHours);
  const proposal = hasOpenProposal(b) ? b.proposal : null;
  const refund = refundEstimate(cfg.refundPolicy?.tiers ?? [], b.startsAt);
  const chartName = snapshotName(b.chartSnapshot);
  const trimmed = reason.trim();

  return (
    <div className="session">
      {back}
      <div className="page-head">
        <div>
          <h1 className="display">{formatDate(b.startsAt, { timeZone: tz })}</h1>
          <p className="meta">{formatTime(b.startsAt, { timeZone: tz })} {t('to')} {formatTime(b.endsAt, { timeZone: tz })} · {tz}</p>
        </div>
        <SessionFlag b={b} />
      </div>

      {isLiveHold(b) && (
        <div className="sess-banner" role="status">
          <p>{t('This time is held for you until {time}. Pay to confirm it.', { time: formatTime(b.holdExpiresAt, { timeZone: tz }) })}</p>
          <Button variant="primary" to={`/book?hold=${b.id}`}>Continue to payment</Button>
        </div>
      )}
      {isLapsedHold(b) && (
        <div className="sess-banner sess-banner--muted" role="status">
          <p>{t('This hold expired before payment, so the time was released. Nothing was charged for it.')}</p>
          <Button to="/book">Book another time</Button>
        </div>
      )}
      {proposal && (
        <div className="sess-banner" role="status">
          <p><b>{t('Your astrologer proposed a new time:')}</b> {when(proposal.startsAt, tz)}
            {proposal.expiresAt && <> <span className="meta">({t('respond by {time}', { time: formatDateTime(proposal.expiresAt, { timeZone: tz }) })})</span></>}</p>
          <div className="sess-actions">
            <Button variant="primary" onClick={() => setDlg('accept')}>Accept new time</Button>
            <Button variant="ghost" onClick={() => setDlg('decline')}>Decline</Button>
          </div>
        </div>
      )}

      <section className="sec">
        <dl className="kv">
          <div><dt>{t('Status')}</dt><dd><SessionFlag b={b} /></dd></div>
          <div><dt>{t('Astrologer')}</dt><dd>{t('Your Astrologer')}</dd></div>
          {chartName && <div><dt>{t('Birth chart')}</dt><dd>{chartName}</dd></div>}
          <div><dt>{t('Price')}</dt><dd>{formatPaise(b.pricePaise, b.currency)}</dd></div>
          {b.confirmedAt && <div><dt>{t('Confirmed')}</dt><dd>{formatDateTime(b.confirmedAt, { timeZone: tz })}</dd></div>}
          <div><dt>{t('Reschedules used')}</dt><dd>{t('{n} of 1', { n: b.rescheduleCount })}</dd></div>
          {b.cancelledAt && <div><dt>{t('Cancelled')}</dt><dd>{formatDateTime(b.cancelledAt, { timeZone: tz })}</dd></div>}
          {b.cancellationReason && <div><dt>{t('Reason')}</dt><dd>{b.cancellationReason}</dd></div>}
          {b.expiredAt && <div><dt>{t('Expired')}</dt><dd>{formatDateTime(b.expiredAt, { timeZone: tz })}</dd></div>}
          <div><dt>{t('Booked')}</dt><dd>{formatDateTime(b.createdAt, { timeZone: tz })}</dd></div>
        </dl>
      </section>

      {(b.status === 'CONFIRMED' || b.status === 'COMPLETED') && <ConsultationPanel bookingId={b.id} startsAt={b.startsAt} tz={tz} />}
      {b.status === 'COMPLETED' && <ReviewForm bookingId={b.id} />}

      {b.status === 'CONFIRMED' && (
        <section className="sec">
          <div className="sess-actions">
            {block ? <p className="muted">{t(BLOCK_COPY[block], { h: cfg.rescheduleMinHours })}</p>
              : <Button onClick={() => setDlg('reschedule')}>Reschedule</Button>}
            {canCancel(b) && <Button variant="danger" onClick={() => setDlg('cancel')}>Cancel session</Button>}
          </div>
        </section>
      )}

      <ConfirmDialog open={dlg === 'cancel'} onClose={closeDlg} danger busy={cancel.isPending} title="Cancel this session?" confirmLabel="Cancel session"
        onConfirm={() => cancel.mutate(trimmed ? { reason: trimmed } : {}, { onSuccess: () => { setReason(''); closeDlg(); } })}>
        <p>{t('Estimated refund under the current policy: {pct}% of {price}. The final amount is set by the server when you cancel.', { pct: refund, price: formatPaise(b.pricePaise, b.currency) })}</p>
        <TextArea label="Reason (optional)" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint={`${reason.length}/500`} />
        <ActionError error={cancel.error} />
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'accept'} onClose={closeDlg} busy={accept.isPending} title="Accept the new time?" confirmLabel="Accept"
        onConfirm={() => accept.mutate(undefined, { onSuccess: closeDlg })}>
        {proposal && <p>{t('Your session will move to {when}.', { when: when(proposal.startsAt, tz) })}</p>}
        <ActionError error={accept.error} />
      </ConfirmDialog>
      <ConfirmDialog open={dlg === 'decline'} onClose={closeDlg} danger busy={decline.isPending} title="Decline the proposed time?" confirmLabel="Decline"
        onConfirm={() => decline.mutate(undefined, { onSuccess: closeDlg })}>
        <p>{t("Declining can't be undone. The session's resulting status will be shown here once the server confirms it.")}</p>
        <ActionError error={decline.error} />
      </ConfirmDialog>
      {dlg === 'reschedule' && <RescheduleDialog open onClose={closeDlg} booking={b} cfg={cfg} tz={tz} />}
    </div>
  );
}
