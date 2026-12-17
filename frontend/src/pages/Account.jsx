import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, describeError, fieldErrors } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { PROFILE_ERRORS, deviceLabel, profileToForm, sortSessions, validateProfileForm } from '../lib/profile.js';
import { formatRelative } from '../lib/time.js';
import Button from '../ui/Button.jsx';
import { ConfirmDialog } from '../ui/Dialog.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { FormError, TextArea, TextField } from '../ui/Field.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import './account.css';
import { useT } from '../i18n/LangProvider.jsx';

/** /account — profile (PATCH /users/me) and signed-in devices (GET/DELETE /auth/sessions, POST /auth/logout-all). */
export default function Account() {
  const { t } = useT();
  return (
    <>
      <div className="page-head">
        <div>
          <p className="crumb">{t('Settings')}</p>
          <h1 className="display">{t('Your account')}</h1>
          <p className="lede">{t('Your name, contact number and time zone, and the devices signed in to ASTRA.')}</p>
        </div>
      </div>
      <ProfileSection />
      <DevicesSection />
    </>
  );
}

function ProfileSection() {
  const { t } = useT();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState(() => profileToForm(user));
  const [errors, setErrors] = useState({});

  // Re-seed when the stored user changes (e.g. after a save or a refresh in another tab).
  useEffect(() => { setForm(profileToForm(user)); }, [user]);

  const save = useMutation({
    mutationFn: (payload) => api.patch('/users/me', payload),
    onSuccess: (u) => { setUser(u); setErrors({}); toast.push(t('Saved'), { tone: 'success' }); },
    onError: (err) => setErrors(fieldErrors(err)),
  });

  const check = validateProfileForm(form, user);
  const unchanged = !check.payload && Object.keys(check.errors).length === 0;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    const r = validateProfileForm(form, user);
    setErrors(r.errors);
    if (r.payload) save.mutate(r.payload);
  };

  const formErr = save.isError && Object.keys(fieldErrors(save.error)).length === 0 ? describeError(save.error) : null;

  return (
    <section className="account-card" aria-labelledby="profile-h">
      <h2 id="profile-h">{t('Profile')}</h2>
      <p className="muted">{t('Signed in as {email}', { email: user?.email })}</p>
      <form onSubmit={submit} noValidate>
        <TextField label="Name" required value={form.displayName} onChange={set('displayName')} error={errors.displayName} maxLength={100} autoComplete="name" />
        <TextField label="Phone" hint="International format, e.g. +919876543210. Leave empty to remove." value={form.phone} onChange={set('phone')} error={errors.phone} type="tel" inputMode="tel" autoComplete="tel" />
        <TextField label="Time zone" hint="IANA name, e.g. Asia/Kolkata. Session times are shown in this zone." value={form.timezone} onChange={set('timezone')} error={errors.timezone} maxLength={64} />
        <FormError>{formErr}</FormError>
        <Button type="submit" busy={save.isPending} disabled={unchanged}>Save changes</Button>
      </form>
    </section>
  );
}

function DevicesSection() {
  const { t } = useT();
  const { endLocal, signOutEverywhere } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const [target, setTarget] = useState(null); // session to revoke
  const [everywhere, setEverywhere] = useState(false);

  const q = useQuery({ queryKey: qk.sessions, queryFn: () => api.get('/auth/sessions') });

  const revoke = useMutation({
    mutationFn: (s) => api.del(`/auth/sessions/${encodeURIComponent(s.id)}`),
    onSuccess: (_d, s) => {
      setTarget(null);
      if (s.current) { endLocal(); nav('/sign-in', { replace: true }); return; }
      qc.invalidateQueries({ queryKey: qk.sessions });
      toast.push(t('Device signed out'), { tone: 'success' });
    },
    onError: (err) => {
      setTarget(null);
      qc.invalidateQueries({ queryKey: qk.sessions });
      toast.push(describeError(err, PROFILE_ERRORS), { tone: 'danger' });
    },
  });

  const all = useMutation({
    mutationFn: () => signOutEverywhere(),
    onSuccess: () => nav('/sign-in', { replace: true }),
    onError: (err) => { setEverywhere(false); toast.push(describeError(err), { tone: 'danger' }); },
  });

  const list = sortSessions(Array.isArray(q.data) ? q.data : q.data?.items ?? []);

  return (
    <section className="account-card" aria-labelledby="devices-h">
      <h2 id="devices-h">{t('Signed-in devices')}</h2>
      {q.isPending ? (
        <Skeleton h="120px" r="12px" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load your devices" />
      ) : (
        <ul className="device-list">
          {list.map((s) => (
            <li key={s.id} className="device-row">
              <div>
                <strong>{deviceLabel(s.userAgent)}</strong>{s.current && <span className="tag"> {t('This device')}</span>}
                {s.lastUsedAt && <small className="muted"> · {t('Last active {when}', { when: formatRelative(s.lastUsedAt) })}</small>}
              </div>
              <Button variant="ghost" onClick={() => setTarget(s)}>{s.current ? 'Sign out' : 'Revoke'}</Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="ghost" onClick={() => setEverywhere(true)}>Sign out everywhere</Button>

      <ConfirmDialog
        open={!!target}
        onClose={() => !revoke.isPending && setTarget(null)}
        onConfirm={() => revoke.mutate(target)}
        title={target?.current ? 'Sign out of this device?' : t('Sign out {device}?', { device: deviceLabel(target?.userAgent) })}
        confirmLabel="Sign out"
        danger
        busy={revoke.isPending}
      />
      <ConfirmDialog
        open={everywhere}
        onClose={() => !all.isPending && setEverywhere(false)}
        onConfirm={() => all.mutate()}
        title="Sign out of every device, including this one?"
        confirmLabel="Sign out everywhere"
        danger
        busy={all.isPending}
      />
    </section>
  );
}
