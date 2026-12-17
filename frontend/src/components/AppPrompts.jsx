import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { useT } from '../i18n/LangProvider.jsx';
import { INSTALL_DISMISS_KEY, installHint } from '../lib/pwa.js';
import './app-prompts.css';

const readDismissed = () => { try { return window.localStorage.getItem(INSTALL_DISMISS_KEY); } catch { return null; } };
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

/**
 * App-level banners for the installable app: "new version" reload, offline notice,
 * and the install hint (browser prompt on Android/desktop Chrome, instructions on iOS Safari).
 */
export default function AppPrompts() {
  const { t } = useT();
  const [update, setUpdate] = useState(null);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [deferred, setDeferred] = useState(null);
  const [dismissedAt, setDismissedAt] = useState(readDismissed);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    const updateSW = registerSW({ onNeedRefresh: () => setUpdate(() => () => updateSW(true)) });
  }, []);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    const before = (e) => { e.preventDefault(); setDeferred(e); };
    const done = () => { setInstalled(true); setDeferred(null); };
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('beforeinstallprompt', before);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('beforeinstallprompt', before);
      window.removeEventListener('appinstalled', done);
    };
  }, []);

  const hint = installHint({
    standalone: installed,
    canPrompt: Boolean(deferred),
    dismissedAt,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
  });

  const dismiss = () => {
    const now = String(Date.now());
    try { window.localStorage.setItem(INSTALL_DISMISS_KEY, now); } catch { /* storage unavailable */ }
    setDismissedAt(now);
  };
  const install = async () => {
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    if (outcome !== 'accepted') dismiss();
  };

  return (
    <div className="app-prompts" aria-live="polite">
      {offline && (
        <div className="app-prompt app-prompt--offline" role="status">
          {t("You're offline. Bookings and charts will load when you reconnect.")}
        </div>
      )}
      {update && (
        <div className="app-prompt" role="status">
          <span>{t('A new version of ASTRA is available.')}</span>
          <button type="button" className="app-prompt__go" onClick={update}>{t('Reload')}</button>
          <button type="button" className="app-prompt__x" onClick={() => setUpdate(null)} aria-label={t('Dismiss')}>×</button>
        </div>
      )}
      {!update && hint === 'native' && (
        <div className="app-prompt">
          <span>{t('Install ASTRA on this device for quicker access.')}</span>
          <button type="button" className="app-prompt__go" onClick={install}>{t('Install app')}</button>
          <button type="button" className="app-prompt__x" onClick={dismiss} aria-label={t('Dismiss')}>×</button>
        </div>
      )}
      {!update && hint === 'ios' && (
        <div className="app-prompt">
          <span>{t('Install ASTRA: tap Share, then “Add to Home Screen”.')}</span>
          <button type="button" className="app-prompt__x" onClick={dismiss} aria-label={t('Dismiss')}>×</button>
        </div>
      )}
    </div>
  );
}
