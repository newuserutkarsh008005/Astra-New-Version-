import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, useCursorList } from '../../lib/api/index.js';
import { qk } from '../../lib/api/keys.js';
import { ADMIN_ERRORS, BOOKING_STATUSES, checkReason, refundable, rupeesToPaise } from '../../lib/staffOps.js';
import { formatDateTime } from '../../lib/time.js';
import { formatPaise } from '../../lib/money.js';
import ReasonDialog from '../../components/ReasonDialog.jsx';
import Button from '../../ui/Button.jsx';
import { Drawer } from '../../ui/Dialog.jsx';
import EmptyState from '../../ui/EmptyState.jsx';
import ErrorState from '../../ui/ErrorState.jsx';
import StatusBadge from '../../ui/StatusBadge.jsx';
import { FormError, SelectField, TextField } from '../../ui/Field.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { useT } from '../../i18n/LangProvider.jsx';
import './admin.css';

const label = (s) => String(s ?? '').replace(/_/g, ' ').toLowerCase();
const CANCELLABLE = new Set(['CONFIRMED']);

// Admin: all bookings (GET /admin/bookings), detail drawer, cancel with reason, refunds on the payment.
export default function AdminBookings() {
  const { t } = useT();
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState(null);
  const query = status ? { status } : {};
  const list = useCursorList(qk.adminList('bookings', query), '/admin/bookings', query);

  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Administration')}</p>
        <h1 className="display">{t('Bookings')}</h1>
        <p className="lede">{t('Every consultation booked on ASTRA. Open one to cancel it or issue a refund.')}</p>
      </div></div>
      <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)}
        options={[{ value: '', label: t('All') }, ...BOOKING_STATUSES.map((s) => ({ value: s, label: label(s) }))]} />
      {list.isPending ? <Skeleton h="8rem" /> : list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> :
        !list.items.length ? <EmptyState title="No bookings">No bookings match this filter.</EmptyState> : (
          <ul className="admin-list">
            {list.items.map((b) => (
              <li key={b.id} className="admin-item">
                <div className="admin-item__main">
                  <strong>{formatDateTime(b.startsAt)}</strong>
                  {b.serviceName && <span className="muted"> · {b.serviceName}</span>}
                  <span className="muted">{formatPaise(b.pricePaise, b.currency)} · #{b.id.slice(0, 8)}</span>
                </div>
                <div className="admin-row">
                  <StatusBadge status={b.status} label={label(b.status)} />
                  <Button variant="ghost" onClick={() => setOpenId(b.id)}>Open</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      {list.hasNextPage && <Button variant="ghost" onClick={() => list.fetchNextPage()} busy={list.isFetchingNextPage}>Load more</Button>}
      <Drawer open={Boolean(openId)} onClose={() => setOpenId(null)} title="Booking">
        {openId && <BookingDetail id={openId} />}
      </Drawer>
    </>
  );
}

function BookingDetail({ id }) {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const [cancelling, setCancelling] = useState(false);
  const detail = useQuery({ queryKey: qk.adminList('booking', { id }), queryFn: () => api.get(`/admin/bookings/${id}`) });
  const cancel = useMutation({
    mutationFn: (reason) => api.post(`/admin/bookings/${id}/cancel`, { reason }),
    onSuccess: (r) => { setCancelling(false); toast.push(`${t('Booking cancelled')} · ${t('refund')} ${r?.refundPercent ?? 0}%`, { tone: 'success' }); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });

  if (detail.isPending) return <Skeleton h="10rem" />;
  if (detail.error) return <ErrorState error={detail.error} onRetry={detail.refetch} />;
  const b = detail.data;
  return (
    <div className="admin-detail">
      <dl className="admin-dl">
        <dt>{t('Status')}</dt><dd><StatusBadge status={b.status} label={label(b.status)} /></dd>
        <dt>{t('Starts')}</dt><dd>{formatDateTime(b.startsAt)}</dd>
        {b.serviceName && <><dt>{t('Service')}</dt><dd>{b.serviceName} · {b.serviceDurationMinutes} min</dd></>}
        <dt>{t('Ends')}</dt><dd>{formatDateTime(b.endsAt)}</dd>
        <dt>{t('Price')}</dt><dd>{formatPaise(b.pricePaise, b.currency)}</dd>
        <dt>{t('Customer')}</dt><dd>#{String(b.customerId).slice(0, 8)}</dd>
        {b.cancellationReason && <><dt>{t('Cancellation reason')}</dt><dd>{b.cancellationReason}</dd></>}
        {b.proposal?.startsAt && <><dt>{t('Proposed time')}</dt><dd>{formatDateTime(b.proposal.startsAt)}</dd></>}
      </dl>
      {CANCELLABLE.has(b.status) && <Button variant="danger" onClick={() => { cancel.reset(); setCancelling(true); }}>Cancel booking</Button>}
      {b.paymentId ? <Refunds paymentId={b.paymentId} grossPaise={b.pricePaise} currency={b.currency} />
        : <p className="muted">{t('No payment is linked to this booking.')}</p>}
      <ReasonDialog open={cancelling} onClose={() => setCancelling(false)} title="Cancel this booking?"
        confirmLabel="Cancel booking" danger required min={3} busy={cancel.isPending}
        error={cancel.error ? t(describeError(cancel.error, ADMIN_ERRORS)) : ''}
        onSubmit={(reason) => cancel.mutate(reason)}>
        <p>{t('The customer is notified and the refund policy is applied automatically. Extra refunds can be issued below.')}</p>
      </ReasonDialog>
    </div>
  );
}

function Refunds({ paymentId, grossPaise, currency }) {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const key = qk.adminList('refunds', { paymentId });
  const refunds = useQuery({ queryKey: key, queryFn: () => api.get(`/admin/payments/${paymentId}/refunds`) });
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const create = useMutation({
    mutationFn: (body) => api.post(`/admin/payments/${paymentId}/refunds`, body),
    onSuccess: () => { setAmount(''); setReason(''); toast.push(t('Refund requested'), { tone: 'success' }); },
    onSettled: () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['admin', 'bookings'] }); },
  });

  const items = Array.isArray(refunds.data) ? refunds.data : refunds.data?.items ?? [];
  const left = refundable(grossPaise, items);
  const submit = (e) => {
    e.preventDefault();
    const paise = rupeesToPaise(amount);
    if (!paise || paise <= 0) return setFormError(t('Enter an amount in rupees.'));
    if (paise > left) return setFormError(`${t('At most')} ${formatPaise(left, currency)}`);
    const r = checkReason(reason, { required: true, min: 3, max: 500 });
    if (r.error) return setFormError(t(r.error));
    setFormError('');
    create.mutate({ amountPaise: paise, reason: r.value });
  };

  return (
    <section className="admin-refunds">
      <h3>{t('Refunds')}</h3>
      {refunds.isPending ? <Skeleton h="3rem" /> : refunds.error ? <ErrorState error={refunds.error} onRetry={refunds.refetch} /> : (
        items.length ? (
          <ul className="admin-list">
            {items.map((r) => (
              <li key={r.id} className="admin-item">
                <div className="admin-item__main">
                  <strong>{formatPaise(r.amountPaise, currency)}</strong>
                  <span className="muted">{r.reason} · {formatDateTime(r.createdAt)}</span>
                </div>
                <StatusBadge status={r.status} label={label(r.status)} />
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t('No refunds yet.')}</p>
      )}
      {left > 0 ? (
        <form onSubmit={submit} className="admin-form">
          <p className="muted">{t('Refundable')}: {formatPaise(left, currency)}</p>
          <TextField label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          <FormError>{formError || (create.error ? t(describeError(create.error, ADMIN_ERRORS)) : '')}</FormError>
          <Button type="submit" busy={create.isPending}>Issue refund</Button>
        </form>
      ) : <p className="muted">{t('Fully refunded.')}</p>}
    </section>
  );
}
