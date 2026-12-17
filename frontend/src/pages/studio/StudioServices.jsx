import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, fieldErrors } from '../../lib/api/index.js';
import { formatPaise } from '../../lib/money.js';
import { ADMIN_ERRORS, validateService } from '../../lib/staffOps.js';
import Button from '../../ui/Button.jsx';
import EmptyState from '../../ui/EmptyState.jsx';
import ErrorState from '../../ui/ErrorState.jsx';
import StatusBadge from '../../ui/StatusBadge.jsx';
import { ConfirmDialog } from '../../ui/Dialog.jsx';
import { FormError, TextArea, TextField } from '../../ui/Field.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { useT } from '../../i18n/LangProvider.jsx';
import '../account.css';
import '../admin/admin.css';

const key = ['studio', 'services'];
const EMPTY = { name: '', description: '', durationMinutes: '60', price: '' };
const toForm = (s) => ({ name: s.name, description: s.description ?? '', durationMinutes: String(s.durationMinutes), price: String(s.pricePaise / 100) });

// Studio: the astrologer's own services (GET/POST/PATCH/DELETE /astrologer/services). Bookings keep a snapshot, so edits never change past sessions.
export default function StudioServices() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: key, queryFn: () => api.get('/astrologer/services') });
  const [editing, setEditing] = useState(null); // null | 'new' | service
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [removing, setRemoving] = useState(null);

  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['services'] }); };
  const save = useMutation({
    mutationFn: (body) => (editing === 'new' ? api.post('/astrologer/services', body) : api.patch(`/astrologer/services/${editing.id}`, body)),
    onSuccess: () => { toast.push(t(editing === 'new' ? 'Service added' : 'Service updated'), { tone: 'success' }); setEditing(null); refresh(); },
    onError: (e) => { setErrors(fieldErrors(e) ?? {}); setFormError(t(describeError(e, ADMIN_ERRORS))); },
  });
  const toggle = useMutation({
    mutationFn: (s) => api.del(`/astrologer/services/${s.id}`),
    onSuccess: () => { setRemoving(null); toast.push(t('Service deactivated'), { tone: 'success' }); refresh(); },
    onError: (e) => toast.push(t(describeError(e, ADMIN_ERRORS)), { tone: 'error' }),
  });

  const open = (s) => { setEditing(s); setForm(s === 'new' ? EMPTY : toForm(s)); setErrors({}); setFormError(''); save.reset(); };
  const submit = () => {
    const { errors: errs, payload } = validateService(form);
    setErrors(errs);
    if (payload) save.mutate(payload);
  };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k) => errors[k] && t(errors[k]);

  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Studio')}</p>
        <h1 className="display">{t('Services')}</h1>
        <p className="lede">{t('Offer different kinds of sessions. Clients choose one when they book; the price and length come from it.')}</p>
      </div><Button onClick={() => open('new')}>Add service</Button></div>
      {q.isPending ? <Skeleton h="160px" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load services" /> : q.data.length === 0 ? (
        <EmptyState title="No services yet" action={<Button onClick={() => open('new')}>Add service</Button>}>{t('Until you add one, clients book the standard session from Booking settings.')}</EmptyState>
      ) : (
        <ul className="admin-list">
          {q.data.map((s) => (
            <li key={s.id} className="admin-row admin-row--between">
              <div>
                <b>{s.name}</b> <StatusBadge status={s.active ? 'ACTIVE' : 'INACTIVE'} />
                <p className="muted">{s.durationMinutes} {t('min')} · {formatPaise(s.pricePaise, s.currency)}</p>
                {s.description && <p className="muted">{s.description}</p>}
              </div>
              <div className="admin-row">
                {s.active && <Button variant="ghost" onClick={() => open(s)}>Edit</Button>}
                {s.active && <Button variant="danger" onClick={() => setRemoving(s)}>Deactivate</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={!!editing} onClose={() => setEditing(null)} onConfirm={submit} busy={save.isPending}
        title={editing === 'new' ? 'Add a service' : 'Edit service'} confirmLabel="Save">
        <TextField label={t('Name')} value={form.name} onChange={set('name')} error={err('name')} maxLength={80} />
        <TextArea label={t('Description (optional)')} rows={3} value={form.description} onChange={set('description')} error={err('description')} />
        <TextField label={t('Duration (minutes)')} type="number" min={15} max={480} step={5} value={form.durationMinutes} onChange={set('durationMinutes')} error={err('durationMinutes')} />
        <TextField label={t('Price (₹)')} inputMode="decimal" value={form.price} onChange={set('price')} error={err('price')} />
        {editing && editing !== 'new' && <p className="muted">{t('Existing bookings keep the price and length they were booked at.')}</p>}
        <FormError>{formError}</FormError>
      </ConfirmDialog>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => toggle.mutate(removing)} busy={toggle.isPending} danger
        title="Deactivate this service?" confirmLabel="Deactivate">
        <p>{t('Clients can no longer book it. Existing bookings are not affected. This cannot be undone here; add a new service to offer it again.')}</p>
      </ConfirmDialog>
    </>
  );
}
