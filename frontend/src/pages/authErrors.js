/** Customer copy for every error the OAuth callback can produce. */
export const CALLBACK_MESSAGES = {
  OAUTH_STATE_INVALID: 'That sign-in link has expired or was opened in a different tab. Please start again.',
  LOGIN_FAILED: 'Google could not confirm your sign-in. Please try again.',
  INVALID_REFRESH_TOKEN: 'Your session has ended. Please sign in again.',
  ACCOUNT_DISABLED: 'This account has been disabled. Please contact support if you think this is a mistake.',
  EMAIL_IN_USE: 'This email is already linked to a different sign-in method.',
  AUTH_NOT_CONFIGURED: 'Sign-in is not available yet. Please try again later.',
  GOOGLE_UNAVAILABLE: 'Google sign-in is not responding right now. Please try again in a moment.',
  access_denied: 'Sign-in was cancelled.',
};

/** Google returns ?error=... when the user cancels; the backend returns error codes. */
export function callbackProblem(params) {
  const gErr = params.get('error');
  if (gErr) return { code: gErr === 'access_denied' ? 'access_denied' : 'LOGIN_FAILED' };
  if (!params.get('code') || !params.get('state')) return { code: 'OAUTH_STATE_INVALID' };
  return null;
}
