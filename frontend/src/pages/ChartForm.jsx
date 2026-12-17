import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, describeError, fieldErrors } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { chartToForm, validateChartForm } from '../lib/chart.js';
import { Drawer } from '../ui/Dialog.jsx';
import { TextField, FormError } from '../ui/Field.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import Button from '../ui/Button.jsx';
import { useToast } from '../ui/Toast.jsx';

/** Create (chart undefined) or edit a birth chart in a drawer. */
export default function ChartForm({ open, onClose, chart, onSaved }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useT();
  const [form, setForm] = useState(() => chartToForm(chart));
  const [errors, setErrors] = useState({});
  useEffect(() => { if (open) { setForm(chartToForm(chart)); setErrors({}); } }, [open, chart]);

  const save = useMutation({
    mutationFn: (payload) => (chart ? api.patch(`/customers/me/charts/${chart.id}`, payload) : api.post('/customers/me/charts', payload)),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: qk.charts });
      if (saved?.id) qc.setQueryData(qk.chart(saved.id), saved);
      toast.push(t(chart ? 'Chart updated.' : 'Chart added.'), { tone: 'success' });
      onSaved?.(saved);
      onClose();
    },
    onError: (err) => setErrors(fieldErrors(err)),
  });

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const { errors: errs, payload } = validateChartForm(form);
    setErrors(errs);
    if (payload) save.mutate(payload);
  };
  const formErr = save.isError && Object.keys(fieldErrors(save.error)).length === 0 ? describeError(save.error) : null;

  return (
    <Drawer
      open={open}
      onClose={save.isPending ? undefined : onClose}
      title={chart ? 'Edit chart' : 'Add a birth chart'}
      actions={<>
        <Button variant="ghost" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" form="chart-form" busy={save.isPending}>{chart ? 'Save changes' : 'Add chart'}</Button>
      </>}
    >
      <form id="chart-form" className="chart-form" onSubmit={submit} noValidate>
        <FormError>{formErr}</FormError>
        <TextField label="Label" hint="For example: Me, Mother, Rahul" required maxLength={60} value={form.label} onChange={set('label')} error={errors.label} />
        <TextField label="Full name" required maxLength={120} autoComplete="name" value={form.fullName} onChange={set('fullName')} error={errors.fullName} />
        <div className="row2">
          <TextField label="Date of birth" type="date" required min="1900-01-01" value={form.dateOfBirth} onChange={set('dateOfBirth')} error={errors.dateOfBirth} />
          <TextField label="Time of birth" type="time" disabled={form.birthTimeUnknown} required={!form.birthTimeUnknown} value={form.birthTimeUnknown ? '' : form.timeOfBirth} onChange={set('timeOfBirth')} error={errors.timeOfBirth} />
        </div>
        <label className="check"><input type="checkbox" checked={form.birthTimeUnknown} onChange={set('birthTimeUnknown')} /> <span>{t('Birth time is unknown')}</span></label>
        <TextField label="Place of birth" hint="City, state, country" required maxLength={200} value={form.placeText} onChange={set('placeText')} error={errors.placeText} />
        <details className="adv" open={!!(form.latitude || form.longitude || form.placeTimezone)}>
          <summary>{t('Coordinates and time zone (optional)')}</summary>
          <div className="row2" style={{ marginTop: 14 }}>
            <TextField label="Latitude" inputMode="decimal" placeholder="18.52" value={form.latitude} onChange={set('latitude')} error={errors.latitude} />
            <TextField label="Longitude" inputMode="decimal" placeholder="73.86" value={form.longitude} onChange={set('longitude')} error={errors.longitude} />
          </div>
          <TextField label="Time zone" hint="IANA name, for example Asia/Kolkata" value={form.placeTimezone} onChange={set('placeTimezone')} error={errors.placeTimezone} />
        </details>
      </form>
    </Drawer>
  );
}
