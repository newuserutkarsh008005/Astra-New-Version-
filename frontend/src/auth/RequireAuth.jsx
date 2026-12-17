import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';
import { PageLoader } from '../ui/Skeleton.jsx';
import ErrorState from '../ui/ErrorState.jsx';

/** Guards customer routes. Unauthenticated visitors go to /sign-in?next=<where they were going>. */
export default function RequireAuth() {
  const { status } = useAuth();
  const loc = useLocation();
  if (status === 'loading') return <PageLoader label="Restoring your session" />;
  if (status === 'error') return <ErrorState title="We could not restore your session" onRetry={() => window.location.reload()} />;
  if (status !== 'signedIn') {
    const next = encodeURIComponent(loc.pathname + loc.search);
    return <Navigate to={`/sign-in?next=${next}`} replace />;
  }
  return <Outlet />;
}
