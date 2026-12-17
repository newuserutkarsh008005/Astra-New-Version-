import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';
import { roleGate, landingFor } from './roles.js';
import { PageLoader } from '../ui/Skeleton.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import Button from '../ui/Button.jsx';

/**
 * Guards the customer app (CUSTOMER), /studio (ASTROLOGER) and /admin (ADMIN). Nothing below renders,
 * so no API query fires, unless the user holds the role. Signed-out visitors go to sign-in like RequireAuth;
 * signed-in users without the role see an access-denied screen. The server still enforces every call.
 */
const COPY = {
  ADMIN: 'This part of ASTRA is for administrators only.',
  ASTROLOGER: 'This part of ASTRA is for the astrologer only.',
  CUSTOMER: 'This part of ASTRA is for customer accounts. Your account is set up for the studio or admin console.',
};

export default function RequireRole({ role }) {
  const { status, user } = useAuth();
  const loc = useLocation();
  const gate = roleGate(status, user, role);
  if (gate === 'loading') return <PageLoader label="Restoring your session" />;
  if (gate === 'error') return <ErrorState title="We could not restore your session" onRetry={() => window.location.reload()} />;
  if (gate === 'signIn') return <Navigate to={`/sign-in?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (gate === 'denied') {
    return (
      <EmptyState as="h1" title="You do not have access to this area" action={<Button to={landingFor(user)} variant="secondary">Go to your home</Button>}>
        {COPY[role] || 'Your account does not have the role this page needs.'}
      </EmptyState>
    );
  }
  return <Outlet />;
}
