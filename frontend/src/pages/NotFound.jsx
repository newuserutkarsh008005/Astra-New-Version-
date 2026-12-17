import { landingFor } from '../auth/roles.js';
import EmptyState from '../ui/EmptyState.jsx';
import Button from '../ui/Button.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';

export default function NotFound() {
  const { status, user } = useAuth();
  return (
    <EmptyState
      as="h1"
      title="This page is not in our sky"
      action={<Button to={status === 'signedIn' ? landingFor(user) : '/'} variant="secondary">{status === 'signedIn' ? 'Go to your home' : 'Back to ASTRA'}</Button>}
    >
      The link may be old, or the page may have moved.
    </EmptyState>
  );
}
