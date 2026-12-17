import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api/index.js';
import { qk } from '../lib/api/keys.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { formatDate, localTimeZone } from '../lib/time.js';
import './home.css';

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const { user: sessionUser } = useAuth();
  const me = useQuery({ queryKey: qk.me, queryFn: () => api.get('/users/me'), initialData: sessionUser ?? undefined });
  const user = me.data;

  return (
    <>
      <header className="page-head">
        <p className="eyebrow">{greeting()}</p>
        <h1 className="page-title">
          {user ? <>Welcome, {user.displayName?.split(' ')[0] || 'friend'}</> : <Skeleton w="12ch" h="1em" />}
        </h1>
        <p className="page-lede">This is your space in ASTRA. Your astrologer, birth charts and consultations will gather here.</p>
      </header>

      {me.isError && !user ? (
        <ErrorState error={me.error} title="We couldn’t load your account" onRetry={() => me.refetch()} />
      ) : (
        <section className="panel home-account" aria-labelledby="acct-title">
          <h2 id="acct-title" className="home-account__title">Your account</h2>
          <dl className="home-account__list">
            <div><dt>Name</dt><dd>{user?.displayName ?? <Skeleton w="10ch" />}</dd></div>
            <div><dt>Email</dt><dd>{user?.email ?? <Skeleton w="16ch" />}</dd></div>
            <div><dt>Time zone</dt><dd>{user ? user.timezone || `${localTimeZone()} (from this device)` : <Skeleton w="12ch" />}</dd></div>
            {user?.createdAt && <div><dt>Member since</dt><dd>{formatDate(user.createdAt)}</dd></div>}
          </dl>
        </section>
      )}
    </>
  );
}
