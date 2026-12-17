import { Link } from 'react-router-dom';
import { useMarkRead, useNotifications } from '../lib/useNotifications.js';
import { notifLink, unreadCount } from '../lib/postSession.js';
import { formatDateTime } from '../lib/time.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useT } from '../i18n/LangProvider.jsx';
import './sessions.css';

export default function Notifications() {
  const q = useNotifications();
  const read = useMarkRead();
  const toast = useToast();
  const { t } = useT();
  const mark = (n) => { if (!n.readAt) read.mutate(n.id, { onError: () => toast.push(t("Couldn't mark that as read."), { tone: 'error' }) }); };
  return (
    <div className="notifs">
      <header className="page-head">
        <div>
          <p className="crumb">{t('Correspondence')}</p>
          <h1 className="display">{t('Notifications')}</h1>
        </div>
      </header>
      {q.isPending ? <Skeleton h="160px" /> : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} title="Couldn't load notifications" />
      ) : q.data.length === 0 ? (
        <EmptyState title="Nothing yet" action={<Button to="/sessions" variant="secondary">Your sessions</Button>}>Booking updates will appear here.</EmptyState>
      ) : (
        <>
          <p className="meta">{t('{n} unread', { n: unreadCount(q.data) })}</p>
          <ul className="notif-list">
            {q.data.map((n) => {
              const to = notifLink(n);
              const body = (<><strong>{n.title}</strong>{n.body && <span>{n.body}</span>}<small className="meta">{formatDateTime(n.createdAt)}</small></>);
              return (
                <li key={n.id} className={n.readAt ? 'read' : 'unread'}>
                  {to ? <Link to={to} onClick={() => mark(n)}>{body}</Link> : <div>{body}</div>}
                  {!n.readAt && <Button variant="ghost" onClick={() => mark(n)}>Mark read</Button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
