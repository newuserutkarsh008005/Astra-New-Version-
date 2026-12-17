import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { LANGS } from './dict.js';
import { LANG_KEY, resolveLang, translate } from './translate.js';

const txFor = (lang) => (v, vars) => (typeof v === 'string' ? translate(lang, v, vars) : v);
const Ctx = createContext({ lang: 'en', html: 'en', setLang: () => {}, t: (k, v, f) => translate('en', k, v, f), tx: txFor('en') });

function readStored() {
  try { return window.localStorage.getItem(LANG_KEY); } catch { return null; }
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => (typeof window === 'undefined' ? 'en' : resolveLang(readStored())));
  useEffect(() => {
    try { window.localStorage.setItem(LANG_KEY, lang); } catch { /* storage unavailable */ }
  }, [lang]);
  const setLang = useCallback((l) => setLangState(resolveLang(l)), []);
  const value = useMemo(() => ({
    lang, setLang, html: LANGS.find((l) => l.key === lang).html,
    t: (key, vars, fallback) => translate(lang, key, vars, fallback),
    tx: txFor(lang),
  }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT() {
  return useContext(Ctx);
}
