/**
 * Install-prompt decisions for the installable (PWA) app.
 * Pure so they can be unit tested; the component gathers the browser signals.
 */
export const INSTALL_DISMISS_KEY = 'astra.install.dismissedAt';
export const DISMISS_DAYS = 14;

/** iPhone/iPad Safari, including iPadOS that reports itself as a Mac. */
export function isIos({ userAgent = '', maxTouchPoints = 0 } = {}) {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/** Only Safari can add to the iOS home screen; in-app browsers and Chrome on iOS cannot. */
export function isIosSafari(signals = {}) {
  const ua = signals.userAgent || '';
  return isIos(signals) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|FBAN|FBAV|Instagram|Line\//.test(ua);
}

export function wasDismissedRecently(dismissedAt, now = Date.now(), days = DISMISS_DAYS) {
  const at = Number(dismissedAt);
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at < days * 24 * 60 * 60 * 1000;
}

/**
 * Which install hint to show: 'native' (browser install button), 'ios' (Share →
 * Add to Home Screen instructions) or null.
 */
export function installHint({ standalone = false, canPrompt = false, dismissedAt = null, now = Date.now(), ...signals } = {}) {
  if (standalone || wasDismissedRecently(dismissedAt, now)) return null;
  if (canPrompt) return 'native';
  if (isIosSafari(signals)) return 'ios';
  return null;
}
