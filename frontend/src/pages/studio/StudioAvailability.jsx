import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, fieldErrors } from '../../lib/api/index.js';
import { qk } from '../../lib/api/keys.js';
import { ADMIN_ERRORS, validateBlock } from '../../lib/staffOps.js';
import { formatDate } from '../../lib/time.js';
import Button from '../../ui/Button.jsx';
import EmptyState from '../../ui/EmptyState.jsx';
import ErrorState from '../../ui/ErrorState.jsx';
import { ConfirmDialog } from '../../ui/Dialog.jsx';
import { FormError, SelectField, TextField } from '../../ui/Field.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { useT } from '../../i18n/LangProvider.jsx';
import '../account.css';
import '../admin/admin.css';

const blocksKey = ['availability', 'blocks'];

// Studio: block whole days or single slots (GET/POST/DELETE /availability/blocks).
export default function StudioAvailability() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const config = useQuery({ queryKey: qk.availabilityConfig, queryFn: () => api.get('/availability/config') });
  const blocks = useQuery({ queryKey: blocksKey, queryFn: () => api.get('/availability/blocks') });
  const [form, setForm] = useState({ date: '', start: '', note: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [removing, setRemoving] = useState(null);

  const add = useMutation({
    mutationFn: (body) => api.post('/availability/blocks', body),
    onSuccess: () => { setForm({ date: '', start: '', note: '' }); toast.push(t('Time blocked'), { tone: 'success' }); },
    onError: (e) => { setErrors(fieldErrors(e) ?? {}); setFormError(t(describeError(e, ADMIN_ERRORS))); },
    onSettled: () => { qc.invalidateQueries({ queryKey: blocksKey }); qc.invalidateQueries({ queryKey: ['availability', 'slots'] }); },
  });
  const del = useMutation({
    mutationFn: (id) => api.del(`/availability/blocks/${id}`),
    onSuccess: () => { setRemoving(null); toast.push(t('Block removed'), { tone: 'success' }); },
    onError: (e) => toast.push(t(describeError(e, ADMIN_ERRORS)), { tone: 'error' }),
    onSettled: () => { qc.invalidateQueries({ queryKey: blocksKey }); qc.invalidateQueries({ queryKey: ['availability', 'slots'] }); },
  });

  const submit = (e) => {
    e.preventDefault();
    setFormError('');
    const { errors: errs, payload } = validateBlock(form);
    setErrors(errs);
    if (payload) add.mutate(payload);
  };
  const slots = config.data?.slotTimes ?? [];
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Studio')}</p>
        <h1 className="display">{t('Availability')}</h1>
        <p className="lede">{t('Block days off or single slots. Clients cannot book blocked times.')}</p>
      </div></div>

      <section className="account-card">
        <h2>{t('Block time')}</h2>
        {config.isPending ? <Skeleton h="3rem" /> : config.isError ? <ErrorState error={config.error} onRetry={config.refetch} /> : (
          <p className="muted">{t('Slots')}: {slots.map((s) => `${s.start}–${s.end}`).join(', ') || '—'} · {config.data.timezone}</p>
        )}
        <form onSubmit={submit} noValidate>
          <div className="admin-row">
            <TextField label="Date" type="date" required value={form.date} onChange={set('date')} error={errors.date} />
            <SelectField label="Slot" value={form.start} onChange={set('start')} error={errors.start}
              options={[{ value: '', label: t('Whole day') }, ...slots.map((s) => ({ value: s.start, label: `${s.start}–${s.end}` }))]} />
          </div>
          <TextField label="Note (only you see this)" value={form.note} onChange={set('note')} error={errors.note} maxLength={500} />
          <FormError>{formError}</FormError>
          <Button type="submit" busy={add.isPending}>Block time</Button>
        </form>
      </section>

      <section className="account-card">
        <h2>{t('Upcoming blocks')}</h2>
        {blocks.isPending ? <Skeleton h="4rem" /> : blocks.isError ? <ErrorState error={blocks.error} onRetry={blocks.refetch} /> :
          !blocks.data?.length ? <EmptyState as="h3" title="Nothing blocked">All slots in the next 90 days are open for booking.</EmptyState> : (
            <ul className="admin-list">
              {blocks.data.map((b) => (
                <li key={b.id} className="admin-item">
                  <div className="admin-item__main">
                    <strong>{formatDate(`${b.date}T12:00:00Z`, { timeZone: 'UTC' })} · {b.start ?? t('Whole day')}</strong>
                    {b.note && <span className="muted">{b.note}</span>}
                  </div>
                  <Button variant="ghost" onClick={() => setRemoving(b)}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
      </section>

      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => del.mutate(removing.id)}
        title="Remove this block?" confirmLabel="Remove" busy={del.isPending}>
        {t('Clients will be able to book this time again.')}
      </ConfirmDialog>
    </>
  );
}
