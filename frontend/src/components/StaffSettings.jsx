import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, fieldErrors, isApiError } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { profileForm, scheduleForm, validateAstroProfile, validateSchedule } from '../lib/staffSettings.js';
import Button from '../ui/Button.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError, TextArea, TextField } from '../ui/Field.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import '../pages/account.css';

// Staff settings, moved out of /account: the astrologer profile lives in the Studio, the booking schedule in Admin.
const is404 = (e) => isApiError(e) && e.status === 404;

export function AstrologerProfileSection() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: [...qk.astrologer, 'own'],
    queryFn: () => api.get('/astrologer/profile').catch((e) => { if (is404(e)) return null; throw e; }),
  });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => { if (q.isSuccess) setForm(profileForm(q.data)); }, [q.isSuccess, q.data]);

  const save = useMutation({
    mutationFn: (payload) => api.put('/astrologer/profile', payload),
    onSuccess: () => { setErrors({}); qc.invalidateQueries({ queryKey: qk.astrologer }); toast.push(t('Astrologer profile saved'), { tone: 'success' }); },
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const r = validateAstroProfile(form);
    setErrors(r.errors);
    if (r.payload) save.mutate(r.payload);
  };
  const formErr = save.isError && Object.keys(fieldErrors(save.error)).length === 0 ? describeError(save.error) : null;

  return (
    <section className="account-card" aria-labelledby="astro-h">
      <h2 id="astro-h">{t('Astrologer profile')}</h2>
      <p className="muted">{t(q.data === null ? 'Not published yet. Customers see this on the About page once saved.' : 'Shown to customers on the About page.')}</p>
      {q.isPending || !form ? <Skeleton h="160px" r="12px" /> : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your profile" />
      ) : (
        <form onSubmit={submit} noValidate>
          <TextField label="Display name" required value={form.displayName} onChange={set('displayName')} error={errors.displayName} maxLength={80} />
          <TextArea label="Bio" value={form.bio} onChange={set('bio')} error={errors.bio} maxLength={2000} rows={5} />
          <TextField label="Languages" required hint="Comma-separated, e.g. Hindi, English." value={form.languages} onChange={set('languages')} error={errors.languages} />
          <FormError>{formErr}</FormError>
          <Button type="submit" busy={save.isPending}>Save profile</Button>
        </form>
      )}
    </section>
  );
}

export function ScheduleSection() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: qk.availabilityConfig,
    queryFn: () => api.get('/availability/config').catch((e) => { if (isApiError(e) && e.code === 'CONFIG_MISSING') return null; throw e; }),
  });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => { if (q.isSuccess) setForm(scheduleForm(q.data)); }, [q.isSuccess, q.data]);

  const save = useMutation({
    mutationFn: (payload) => api.post('/admin/config', payload),
    onSuccess: () => {
      setErrors({});
      qc.invalidateQueries({ queryKey: ['availability'] });
      toast.push(t('Schedule published'), { tone: 'success' });
    },
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const r = validateSchedule(form, q.data);
    setErrors(r.errors);
    if (r.payload) save.mutate(r.payload);
  };
  const formErr = save.isError && Object.keys(fieldErrors(save.error)).length === 0 ? describeError(save.error) : null;

  return (
    <section className="account-card" aria-labelledby="sched-h">
      <h2 id="sched-h">{t('Booking schedule')}</h2>
      <p className="muted">{q.data === null ? t('Not configured yet — booking stays closed until you publish one.') : q.data ? t('Version {v}. Saving publishes a new version.', { v: q.data.version ?? '—' }) : ''}</p>
      {q.isPending || !form ? <Skeleton h="200px" r="12px" /> : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load the schedule" />
      ) : (
        <form onSubmit={submit} noValidate>
          <TextField label="Time zone" required hint="IANA name; slot times below are in this zone." value={form.timezone} onChange={set('timezone')} error={errors.timezone} />
          <TextField label="Daily slots" required hint="Comma-separated, 24-hour, e.g. 10:00-11:00, 15:30-16:30." value={form.slots} onChange={set('slots')} error={errors.slots ?? errors.slotTimes} />
          <TextField label="Session price (₹)" required inputMode="decimal" value={form.price} onChange={set('price')} error={errors.price ?? errors.sessionPricePaise} />
          <TextField label="First bookable day" hint="Days from today (0 = today)." inputMode="numeric" value={form.windowStartDays} onChange={set('windowStartDays')} error={errors.windowStartDays} />
          <TextField label="Last bookable day" hint="Days from today." inputMode="numeric" value={form.windowEndDays} onChange={set('windowEndDays')} error={errors.windowEndDays} />
          <TextField label="Payment hold (minutes)" hint="How long a slot is held while paying." inputMode="numeric" value={form.holdMinutes} onChange={set('holdMinutes')} error={errors.holdMinutes} />
          <TextField label="Reason for change" required hint="Kept in the audit log." value={form.reason} onChange={set('reason')} error={errors.reason} maxLength={500} />
          <FormError>{formErr}</FormError>
          <Button type="submit" busy={save.isPending}>Publish schedule</Button>
        </form>
      )}
    </section>
  );
}
