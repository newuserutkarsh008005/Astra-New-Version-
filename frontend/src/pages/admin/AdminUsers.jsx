import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, describeError, useCursorList } from '../../lib/api/index.js';
import { qk } from '../../lib/api/keys.js';
import { ADMIN_ERRORS, USER_STATUSES } from '../../lib/staffOps.js';
import { formatDateTime } from '../../lib/time.js';
import ReasonDialog from '../../components/ReasonDialog.jsx';
import Button from '../../ui/Button.jsx';
import EmptyState from '../../ui/EmptyState.jsx';
import ErrorState from '../../ui/ErrorState.jsx';
import StatusBadge from '../../ui/StatusBadge.jsx';
import { SelectField } from '../../ui/Field.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { useToast } from '../../ui/Toast.jsx';
import { useT } from '../../i18n/LangProvider.jsx';
import './admin.css';

// Admin: user accounts with suspend / reactivate (GET /admin/users, POST /admin/users/:id/suspend|reactivate).
export default function AdminUsers() {
  const { t } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const query = status ? { status } : {};
  const list = useCursorList(qk.adminList('users', query), '/admin/users', query);
  const [target, setTarget] = useState(null); // { user, action }
  const act = useMutation({
    mutationFn: ({ user, action, reason }) => api.post(`/admin/users/${user.id}/${action}`, reason ? { reason } : {}),
    onSuccess: (_, v) => { setTarget(null); toast.push(t(v.action === 'suspend' ? 'Account suspended' : 'Account reactivated'), { tone: 'success' }); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });

  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Administration')}</p>
        <h1 className="display">{t('Users')}</h1>
        <p className="lede">{t('Accounts on ASTRA. Suspending signs the person out and blocks booking.')}</p>
      </div></div>
      <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)}
        options={[{ value: '', label: t('All') }, ...USER_STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, ' ').toLowerCase() }))]} />
      {list.isPending ? <Skeleton h="8rem" /> : list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> :
        !list.items.length ? <EmptyState title="No users">No accounts match this filter.</EmptyState> : (
          <ul className="admin-list">
            {list.items.map((u) => (
              <li key={u.id} className="admin-item">
                <div className="admin-item__main">
                  <strong>{u.displayName || u.email}</strong>
                  <span className="muted">{u.email} · {u.role}</span>
                  <span className="muted">{t('Joined')} {formatDateTime(u.createdAt)}{u.lastLoginAt ? ` · ${t('Last sign-in')} ${formatDateTime(u.lastLoginAt)}` : ''}</span>
                  {u.suspendedReason && <span className="muted">{t('Reason')}: {u.suspendedReason}</span>}
                </div>
                <div className="admin-row">
                  <StatusBadge status={u.status} label={u.status.replace(/_/g, ' ').toLowerCase()} />
                  {u.status === 'ACTIVE' && <Button variant="ghost" onClick={() => { act.reset(); setTarget({ user: u, action: 'suspend' }); }}>Suspend</Button>}
                  {u.status === 'SUSPENDED' && <Button variant="ghost" onClick={() => { act.reset(); setTarget({ user: u, action: 'reactivate' }); }}>Reactivate</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      {list.hasNextPage && <Button variant="ghost" onClick={() => list.fetchNextPage()} busy={list.isFetchingNextPage}>Load more</Button>}
      <ReasonDialog open={Boolean(target)} onClose={() => setTarget(null)}
        title={target?.action === 'suspend' ? 'Suspend this account?' : 'Reactivate this account?'}
        confirmLabel={target?.action === 'suspend' ? 'Suspend' : 'Reactivate'} danger={target?.action === 'suspend'}
        required={target?.action === 'suspend'} busy={act.isPending}
        error={act.error ? t(describeError(act.error, ADMIN_ERRORS)) : ''}
        onSubmit={(reason) => act.mutate({ ...target, reason })}>
        <p>{target?.user.email}</p>
      </ReasonDialog>
    </>
  );
}
